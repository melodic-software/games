const rate = 8000;
const bytesEach = 2;
const headerBytes = 44;
const loudness = 9000;

/** A sound file with one tone, so many seconds long. */
export function toneOf({ hertz, seconds }: { readonly hertz: number; readonly seconds: number }) {
  const count = rate * seconds;
  const size = count * bytesEach;
  const file = Buffer.alloc(headerBytes + size);
  file.write("RIFF", 0);
  file.writeUInt32LE(headerBytes - 8 + size, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(rate * bytesEach, 28);
  file.writeUInt16LE(bytesEach, 32);
  file.writeUInt16LE(bytesEach * 8, 34);
  file.write("data", 36);
  file.writeUInt32LE(size, 40);
  for (let index = 0; index < count; index += 1) {
    const wave = Math.sin((index / rate) * hertz * 2 * Math.PI);
    file.writeInt16LE(Math.round(wave * loudness), headerBytes + index * bytesEach);
  }
  return file;
}
