import { Vector2D } from '../math.js';
export class CanvasPen2D {
    constructor(el) {
        this.context = el.getContext('2d');
        this.size = new Vector2D(el.width, el.height);
    }
    drawRectangle(position, size, color, rotation = 0) {
        const x = position.x, y = this.size.y - position.y - size.y;
        rotation = -rotation;
        this.context.fillStyle = color;
        this.context.save();
        this.context.translate(x, y);
        this.context.rotate(rotation);
        this.context.fillRect(0, 0, size.x, size.y);
        this.context.restore();
    }
    drawLine(start, finish, params = {}) {
        const sy = this.size.y - start.y;
        const fy = this.size.y - finish.y;
        this.context.beginPath();
        if (params.color)
            this.context.strokeStyle = params.color;
        if (params.width)
            this.context.lineWidth = params.width;
        if (params.cap)
            this.context.lineCap = params.cap;
        if (params.miterLimit)
            this.context.miterLimit = params.miterLimit;
        this.context.moveTo(start.x, sy);
        this.context.lineTo(finish.x, fy);
        this.context.stroke();
        this.context.closePath();
    }
    drawBorder(position, size, color, params = {}) {
        const x = position.x, y = this.size.y - position.y - size.y;
        params.rotation = -(params.rotation || 0);
        this.context.lineWidth = params.width || 2;
        this.context.strokeStyle = color;
        this.context.save();
        this.context.beginPath();
        this.context.translate(x, y);
        if (params.scaler)
            this.context.scale(params.scaler.x, params.scaler.y);
        this.context.rotate(params.rotation);
        this.context.rect(0, 0, size.x, size.y);
        this.context.stroke();
        this.context.closePath();
        this.context.restore();
    }
    drawCircle(position, radius, color, fillColor) {
        const x = position.x, y = this.size.y - position.y;
        this.context.beginPath();
        this.context.strokeStyle = color;
        this.context.arc(x, y, radius, 0, 2 * Math.PI);
        if (fillColor) {
            this.context.fillStyle = fillColor;
            this.context.fill();
        }
        this.context.stroke();
        this.context.closePath();
    }
    drawText(content, position, params = {}) {
        const x = position.x, y = this.size.y - position.y;
        this.context.textAlign = params.align || 'start';
        this.context.textBaseline = params.baseline || 'alphabetic';
        this.context.lineWidth = params.width || 1;
        this.context.font = `${params.size || 20}px ${params.font || 'Consolas'}`;
        if (params.fill ?? true) {
            this.context.fillStyle = params.color || '#000000';
            this.context.fillText(content, x, y);
        }
        else {
            this.context.strokeStyle = params.color || '#000000';
            this.context.strokeText(content, x, y);
        }
    }
    drawImage(image, position, params = {}) {
        const src = params.rect || { position: new Vector2D(0, 0), size: new Vector2D(image.width, image.height) };
        const dw = params.size?.x ?? src.size.x, dh = params.size?.y ?? src.size.y;
        const x = position.x, y = this.size.y - position.y - (params.size?.y || image.height);
        params.rotation = -(params.rotation || 0);
        this.context.save();
        this.context.translate(x, y);
        this.context.rotate(params.rotation);
        if (params.scaler)
            this.context.scale(params.scaler.x, params.scaler.y);
        if (params.mode)
            this.context.globalCompositeOperation = params.mode;
        const dx = params.scaler ? (params.scaler.x > 0 ? 0 : -dw) : 0;
        this.context.drawImage(image, src.position.x, image.height - src.position.y - src.size.y, src.size.x, src.size.y, dx, 0, dw, dh);
        this.context.restore();
    }
    clear() {
        this.context.clearRect(0, 0, this.size.x, this.size.y);
    }
    get smoothimage() {
        return this.context.imageSmoothingEnabled;
    }
    set smoothimage(value) {
        this.context.imageSmoothingEnabled = value;
    }
    static init(canvas) {
        if (!this.canvases.has(canvas)) {
            this.canvases.add(canvas);
            canvas.width *= this.dpr;
            canvas.height *= this.dpr;
        }
        const pen = new CanvasPen2D(canvas);
        pen.context.scale(this.dpr, this.dpr);
        return pen;
    }
}
CanvasPen2D.dpr = window.devicePixelRatio || 1;
CanvasPen2D.canvases = new WeakSet();
export class OffscreenCanvas {
    /**
     * `width` and `height` are drawing units (game pixels), not backing pixels:
     * the buffer allocates `width * scale` by `height * scale` and pre-scales its
     * context, so everything drawn in game pixels still lands on real pixels.
     */
    constructor(target, width = target.width, height = target.height, scale = CanvasPen2D.dpr) {
        this.canvas = document.createElement('canvas');
        this.scale = scale;
        this.canvas.width = Math.max(1, Math.round(width * scale));
        this.canvas.height = Math.max(1, Math.round(height * scale));
        this.pen = new CanvasPen2D(this.canvas);
        this.pen.context.scale(scale, scale);
        this.pen.smoothimage = true;
    }
    blit(target) {
        target.clear();
        // Upload at the drawing-unit size: the target carries the same scale, so
        // buffer pixels map one to one onto the backing store instead of being
        // upscaled from a low resolution frame.
        target.context.drawImage(this.canvas, 0, 0, this.canvas.width / this.scale, this.canvas.height / this.scale);
        this.pen.clear();
    }
}
