import { localMedia } from './media-storage.js';

export const MAX_PHOTOS = 8;

export async function albumStorage(next) {
  return (await localMedia('album', 'photos', next)) ?? [];
}

export async function preparePhoto(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#09101d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { name: file.name.slice(0, 100), data: canvas.toDataURL('image/jpeg', 0.79) };
  } finally { bitmap.close(); }
}

export async function photoPreviews(photos, longestSide, quality) {
  return Promise.all(photos.map(async photo => {
    const image = new Image();
    image.src = photo.data;
    await image.decode();
    const scale = Math.min(1, longestSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return { name: photo.name, data: canvas.toDataURL('image/jpeg', quality) };
  }));
}

export function demoPhotos() {
  const cards = [['冬夜流星','#101633','#fecca0','✦'], ['雪山来信','#162e43','#b4e3f6','❄'], ['平安铃声','#45233f','#f9a6c6','♫']];
  return cards.map(([name, dark, light, symbol]) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 440;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(30, 0, 440, 440);
    gradient.addColorStop(0, dark);
    gradient.addColorStop(1, '#080a12');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 440, 440);
    ctx.strokeStyle = light;
    ctx.lineWidth = 2;
    ctx.strokeRect(25, 25, 390, 390);
    for (let i = 0; i < 32; i++) {
      ctx.fillStyle = `${light}70`;
      ctx.fillRect(34 + (i * 127) % 372, 34 + (i * 91) % 370, i % 3 + 1, i % 3 + 1);
    }
    ctx.fillStyle = light;
    ctx.textAlign = 'center';
    ctx.font = '120px serif';
    ctx.fillText(symbol, 220, 247);
    ctx.font = '27px system-ui';
    ctx.fillText(name, 220, 322);
    return { name, data: canvas.toDataURL('image/jpeg', 0.84) };
  });
}

export function validateAlbum(photos) {
  if (!Array.isArray(photos) || photos.length > MAX_PHOTOS || photos.some(photo =>
    typeof photo?.name !== 'string' || photo.name.length > 100 || typeof photo.data !== 'string' ||
    photo.data.length > 1_700_000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo.data))) {
    throw new Error('作品文件里的照片格式不正确');
  }
  return photos;
}
