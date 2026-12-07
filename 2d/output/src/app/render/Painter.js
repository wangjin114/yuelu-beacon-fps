export class Painter {
    constructor(game, view) {
        this.game = game;
        this.view = view;
    }
    block(color, x, y, w, h) {
        this.view.ctx.fillStyle = color;
        this.view.ctx.fillRect(Math.round(x), Math.round(y), w, h);
    }
    polygon(color, points) {
        this.view.ctx.fillStyle = color;
        this.view.ctx.beginPath();
        points.forEach(([x, y], index) => index ? this.view.ctx.lineTo(Math.round(x), Math.round(y)) : this.view.ctx.moveTo(Math.round(x), Math.round(y)));
        this.view.ctx.closePath();
        this.view.ctx.fill();
    }
    label(text, x, y, size, color) {
        this.view.ctx.fillStyle = color;
        this.view.ctx.font = `bold ${size}px "Microsoft YaHei", sans-serif`;
        this.view.ctx.textAlign = "center";
        this.view.ctx.fillText(text, x, y);
    }
    seeded(n) {
        const value = Math.sin(n * 127.1 + 17.73) * 43758.5453;
        return value - Math.floor(value);
    }
}
