/** Cutting a square out of a picture from the computer. Discord crops others to the middle by itself. */
export interface Crop {
  /** Middle of the square, from 0 to 1 of the picture's width and height. */
  x: number;
  y: number;
  /** 1 is the largest square that fits. 2 shows half of its width. */
  zoom: number;
}

export const WHOLE: Crop = { x: 0.5, y: 0.5, zoom: 1 };
export const MAX_ZOOM = 8;

export interface Size {
  width: number;
  height: number;
}
const within = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The part of the picture inside the square, in its own pixels. */
export function area({ width, height }: Size, { x, y, zoom }: Crop) {
  const side = Math.min(width, height) / zoom;
  return { left: x * width - side / 2, top: y * height - side / 2, side };
}

/** The nearest crop that has no empty edge. */
export function fit(size: Size, crop: Crop): Crop {
  const zoom = within(crop.zoom, 1, MAX_ZOOM);
  const half = Math.min(size.width, size.height) / zoom / 2;
  return {
    zoom,
    x: within(crop.x, half / size.width, 1 - half / size.width),
    y: within(crop.y, half / size.height, 1 - half / size.height),
  };
}

/** After the picture was dragged by a part of the square's side: to the right shows more of the left. */
export function drag(size: Size, crop: Crop, dx: number, dy: number): Crop {
  const { side } = area(size, crop);
  return fit(size, { ...crop, x: crop.x - (dx * side) / size.width, y: crop.y - (dy * side) / size.height });
}

/** Draws the square onto a canvas that already has its size. */
export function draw(canvas: HTMLCanvasElement, picture: ImageBitmap, crop: Crop) {
  const { left, top, side } = area(picture, crop);
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.clearRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, left, top, side, side, 0, 0, canvas.width, canvas.height);
}
