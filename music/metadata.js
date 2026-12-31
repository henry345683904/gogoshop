// Read tags only from the user's uploaded library. Audio playback stays in <audio>.
window.readMusicTags = (() => {
  const maximumTagSize = 512 * 1024;
  const utf8 = new TextDecoder("utf-8");
  const latin = new TextDecoder("windows-1252");
  const ascii = bytes => String.fromCharCode(...bytes);
  const uint32 = (bytes, offset) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset);
  const syncSafe = bytes => bytes.reduce((value, byte) => value * 128 + (byte & 127), 0);
  function decodeText(bytes) {
    if (!bytes.length) return "";
    const encoding = bytes[0], content = bytes.subarray(1);
    let decoder = latin;
    if (encoding === 3) decoder = utf8;
    if (encoding === 2) decoder = new TextDecoder("utf-16be");
    if (encoding === 1) decoder = new TextDecoder(content[0] === 254 && content[1] === 255 ? "utf-16be" : "utf-16le");
    return decoder.decode(content).replace(/^\uFEFF/,"").split("\0").filter(Boolean).join(" / ").trim().slice(0,300);
  }
  async function read(song, offset, length) {
    if (song.blob) return new Uint8Array(await song.blob.slice(offset,offset+length).arrayBuffer());
    const response = await fetch(song.url,{
      headers:{Range:`bytes=${offset}-${offset+length-1}`},
      signal:AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error("Cannot read audio tags");
    // Cancel after the requested bytes even if an intermediary ignores Range.
    const skip = response.status === 206 ? 0 : offset;
    if (skip > maximumTagSize) { await response.body?.cancel(); throw new Error("Range unsupported"); }
    const reader = response.body.getReader(), chunks = [];
    let received = 0;
    try {
      while (received < skip+length) {
        const {done,value} = await reader.read();
        if (done) break;
        const part = value.subarray(0,skip+length-received);
        chunks.push(part); received += part.length;
      }
    } finally { await reader.cancel(); }
    const result = new Uint8Array(received);
    let index = 0;
    for (const chunk of chunks) { result.set(chunk,index); index += chunk.length; }
    return result.subarray(skip);
  }
  function id3(bytes, version, flags) {
    const tags = {};
    if (flags & 128) bytes = bytes.filter((byte,index) => !(byte === 0 && bytes[index-1] === 255));
    let offset = 0;
    if (flags & 64 && bytes.length >= 4) offset = version === 4 ? syncSafe(bytes.subarray(0,4)) : 4+uint32(bytes,0);
    while (offset+(version === 2 ? 6 : 10) <= bytes.length) {
      const short = version === 2, header = short ? 6 : 10;
      const name = ascii(bytes.subarray(offset,offset+(short ? 3 : 4)));
      if (!/^[A-Z0-9]{3,4}$/.test(name)) break;
      const size = short ? bytes[offset+3]*65536+bytes[offset+4]*256+bytes[offset+5]
        : version === 4 ? syncSafe(bytes.subarray(offset+4,offset+8)) : uint32(bytes,offset+4);
      if (!size || offset+header+size > bytes.length) break;
      let payload = bytes.subarray(offset+header,offset+header+size);
      const formatFlags = short ? 0 : bytes[offset+9];
      const unsupported = version === 3 ? formatFlags & 224 : version === 4 ? formatFlags & 77 : 0;
      if (version === 4 && formatFlags & 2) payload = payload.filter((byte,index) => !(byte === 0 && payload[index-1] === 255));
      if (!unsupported) {
        if (name === "TPE1" || name === "TP1") tags.artist = decodeText(payload);
        if (name === "TALB" || name === "TAL") tags.album = decodeText(payload);
      }
      offset += header+size;
    }
    return tags;
  }
  function mp4Tags(bytes) {
    const tags = {};
    function walk(start,end,depth) {
      if (depth>7) return;
      for (let offset=start; offset+8<=end;) {
        const size = uint32(bytes,offset), type = ascii(bytes.subarray(offset+4,offset+8));
        if (size<8 || offset+size>end) break;
        if (["moov","udta","meta","ilst"].includes(type)) walk(offset+8+(type==="meta"?4:0),offset+size,depth+1);
        if (type === "©ART" || type === "aART" || type === "©alb") {
          for (let child=offset+8;child+16<=offset+size;) {
            const childSize = uint32(bytes,child);
            if (childSize<16 || child+childSize>offset+size) break;
            if (ascii(bytes.subarray(child+4,child+8)) === "data") {
              const value = utf8.decode(bytes.subarray(child+16,child+childSize)).replace(/\0/g,"").trim().slice(0,300);
              if (type === "©alb") tags.album = value;
              else if (type === "©ART" || !tags.artist) tags.artist = value;
            }
            child += childSize;
          }
        }
        offset += size;
      }
    }
    walk(0,bytes.length,0);
    return tags;
  }
  async function readEmbedded(song) {
    const head = await read(song,0,10);
    if (head.length>=10 && ascii(head.subarray(0,3)) === "ID3" && [2,3,4].includes(head[3])) {
      const size = syncSafe(head.subarray(6,10));
      return id3(await read(song,10,Math.min(size,maximumTagSize)),head[3],head[5]);
    }
    if (song.extension === "m4a") {
      for (let offset=0,atoms=0;offset+8<song.size && atoms<100;atoms++) {
        const header = await read(song,offset,16);
        if (header.length<8) break;
        let size = uint32(header,0);
        if (size===1 && header.length>=16) size = uint32(header,8)*4294967296+uint32(header,12);
        if (size<8 || !Number.isSafeInteger(size) || offset+size>song.size) break;
        if (ascii(header.subarray(4,8)) === "moov") {
          if (size>maximumTagSize) return {};
          return mp4Tags(await read(song,offset,size));
        }
        offset += size;
      }
    }
    if (song.extension === "mp3" && song.size>=128) {
      const tail = await read(song,song.size-128,128);
      if (ascii(tail.subarray(0,3)) === "TAG") return {
        artist:latin.decode(tail.subarray(33,63)).replace(/\0/g,"").trim(),
        album:latin.decode(tail.subarray(63,93)).replace(/\0/g,"").trim()
      };
    }
    return {};
  }
  return async song => {
    const tags = await readEmbedded(song);
    if (tags.artist && tags.album) return tags;
    const root = String(window.GOGO_SHOP_CONFIG?.supabaseUrl || "").replace(/\/$/,"");
    if (!root || !song.name) return tags;
    try {
      const response = await fetch(`${root}/functions/v1/music-search?q=${encodeURIComponent(song.name)}`,{
        signal:AbortSignal.timeout(15000)
      });
      if (!response.ok) return tags;
      const data = await response.json();
      const normalize = value => String(value || "").normalize("NFKC").trim().toLowerCase();
      const matches = (data.songs || []).filter(item => normalize(item.title) === normalize(song.name));
      const artists = [...new Set(matches.map(item => item.artist).filter(Boolean))];
      // Only supplement unambiguous exact-title credits; never choose the first result.
      if (!tags.artist && artists.length === 1) tags.artist = artists[0];
      const albums = [...new Set(matches.filter(item => normalize(item.artist) === normalize(tags.artist)).map(item => item.album).filter(Boolean))];
      if (!tags.album && tags.artist && albums.length === 1) tags.album = albums[0];
    } catch { /* Missing external metadata must never interrupt the library. */ }
    return tags;
  };
})();
