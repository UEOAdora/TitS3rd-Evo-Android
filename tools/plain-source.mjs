import fs from 'node:fs';

export function openArchiveSource(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    function read(offset,n) {
      if (!Number.isSafeInteger(n) || !Number.isSafeInteger(offset) ||
          n<0 || offset<0 || n>size-offset) throw Error('PSARC read out of bounds');
      const b=Buffer.allocUnsafe(n);
      if(fs.readSync(fd,b,0,n,offset)!==n) throw Error('Incomplete PSARC read');
      return b;
    }
    if(size<4 || read(0,4).toString('latin1')!=='PSAR')
      throw Error('Expected a readable standard PSARC file: '+file);
    return {size,read,close:()=>fs.closeSync(fd)};
  } catch(e) { fs.closeSync(fd); throw e; }
}
