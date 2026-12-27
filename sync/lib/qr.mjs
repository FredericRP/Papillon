import { readFile } from "node:fs/promises";

import jpeg from "jpeg-js";
import jsQR from "jsqr";
import { PNG } from "pngjs";

// Le QR code Pronote contient un JSON { jeton, login, url }.
export function parseQrText(text) {
  let data;
  try {
    data = JSON.parse(text.trim());
  } catch {
    throw new Error("Le contenu du QR code n'est pas le JSON attendu (il doit commencer par « { »).");
  }
  const { jeton, login, url } = data;
  if (!jeton || !login || !url) {
    throw new Error("Le QR code ne contient pas jeton, login et url : est-ce bien le QR code « appli mobile » de Pronote ?");
  }
  return { jeton, login, url };
}

export async function decodeQrImage(path) {
  const buffer = await readFile(path);
  let image;
  if (buffer[0] === 0x89 && buffer[1] === 0x50) {
    image = PNG.sync.read(buffer);
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    image = jpeg.decode(buffer, { useTArray: true });
  } else {
    throw new Error("Image non reconnue : utilisez une capture PNG ou JPEG du QR code.");
  }
  const result = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
  if (!result) {
    throw new Error("Aucun QR code lisible dans l'image : recadrez la capture sur le QR code.");
  }
  return result.data;
}
