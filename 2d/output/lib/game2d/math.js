export class Vector2D {
    constructor(x, y) {
        if (x instanceof Array) {
            this.x = x[0];
            this.y = x[1];
        }
        else if (typeof x === 'number') {
            if (typeof y === 'number') {
                this.x = x;
                this.y = y;
            }
            else {
                this.x = Math.cos(x);
                this.y = Math.sin(x);
            }
        }
        else
            this.zero();
    }
    clone() {
        return new Vector2D(this.x, this.y);
    }
    set(vector) {
        this.x = vector.x;
        this.y = vector.y;
        return this;
    }
    add(vector) {
        return new Vector2D(this.x + vector.x, this.y + vector.y);
    }
    sub(vector) {
        return new Vector2D(this.x - vector.x, this.y - vector.y);
    }
    mul(scaler) {
        return new Vector2D(this.x * scaler, this.y * scaler);
    }
    div(scaler) {
        return new Vector2D(this.x / scaler, this.y / scaler);
    }
    dot(vector) {
        return this.x * vector.x + this.y * vector.y;
    }
    get mag2() {
        return this.x ** 2 + this.y ** 2;
    }
    get mag() {
        return Math.sqrt(this.mag2);
    }
    dist(vector) {
        return Math.sqrt((this.x - vector.x) ** 2 + (this.y - vector.y) ** 2);
    }
    unit() {
        return this.div(this.mag);
    }
    // default: vector = (1, 0)
    angle(vector = new Vector2D(1, 0)) {
        return Math.acos(this.dot(vector) / (this.mag ** 2));
    }
    inverse() {
        return new Vector2D(-this.x, -this.y);
    }
    lateral() {
        return new Vector2D(-this.y, this.x);
    }
    transform(matrix) {
        return new Vector2D(this.x * matrix.data[0][0] + this.y * matrix.data[0][1] + matrix.data[0][2], this.x * matrix.data[1][0] + this.y * matrix.data[1][1] + matrix.data[1][2]);
    }
    zero() {
        this.x = 0;
        this.y = 0;
    }
    map(fn) {
        return new Vector2D(fn(this.x), fn(this.y));
    }
    equal(vector) {
        return this.x === vector.x && this.y === vector.y;
    }
    static of(o, n) {
        if (typeof o === 'number')
            return new Vector2D(o, n);
        if (!o)
            return null;
        if (o instanceof Vector2D)
            return o.clone();
        else if (o instanceof Array)
            return new Vector2D(o[0], o[1]);
        return 'x' in o ? new Vector2D(o.x, o.y) : new Vector2D(o.width, o.height);
    }
    static lerp(a, b, process) {
        return new Vector2D(a.x + (b.x - a.x) * process, a.y + (b.y - a.y) * process);
    }
}
export function det2D(matrix) {
    return matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0];
}
// 3 * 2 square matrix
export class TransformationMatrix2D {
    constructor(matrix) {
        if (matrix)
            this.data = matrix.map(row => row.slice());
        else
            this.data = [
                [1, 0, 0],
                [0, 1, 0]
            ];
    }
    clone() {
        return new TransformationMatrix2D(this.data);
    }
    mul(matrix) {
        return new TransformationMatrix2D([
            [
                this.data[0][0] * matrix.data[0][0] + this.data[0][1] * matrix.data[1][0],
                this.data[0][0] * matrix.data[0][1] + this.data[0][1] * matrix.data[1][1],
                this.data[0][0] * matrix.data[0][2] + this.data[0][1] * matrix.data[1][2] + this.data[0][2]
            ],
            [
                this.data[1][0] * matrix.data[0][0] + this.data[1][1] * matrix.data[1][0],
                this.data[1][0] * matrix.data[0][1] + this.data[1][1] * matrix.data[1][1],
                this.data[1][0] * matrix.data[0][2] + this.data[1][1] * matrix.data[1][2] + this.data[1][2]
            ]
        ]);
    }
    get det() {
        return det2D(this.data);
    }
    inverse() {
        const det = this.det;
        if (det === 0)
            return null;
        const result = new TransformationMatrix2D([
            [
                this.data[1][1],
                -this.data[0][1],
                this.data[0][1] * this.data[1][2] - this.data[0][2] * this.data[1][1]
            ],
            [
                -this.data[1][0],
                this.data[0][0],
                this.data[0][2] * this.data[1][0] - this.data[0][0] * this.data[1][2]
            ]
        ]);
        for (let i = 0; i < 2; i++)
            for (let j = 0; j < 3; j++)
                result.data[i][j] /= det;
        return result;
    }
    static rotate(angle, point) {
        if (point)
            return this.move(point).mul(this.rotate(angle)).mul(this.move(point.inverse()));
        const s = Math.sin(angle), c = Math.cos(angle);
        return new TransformationMatrix2D([
            [c, -s, 0],
            [s, c, 0]
        ]);
    }
    static move(movement) {
        return new TransformationMatrix2D([
            [1, 0, movement.x],
            [0, 1, movement.y]
        ]);
    }
    static scale(scaler, point) {
        if (point)
            return this.move(point).mul(this.scale(scaler)).mul(this.move(point.inverse()));
        return new TransformationMatrix2D([
            [scaler.x, 0, 0],
            [0, scaler.y, 0]
        ]);
    }
    static map(axisX, axisY) {
        return new TransformationMatrix2D([
            [axisX.x, axisX.y, 0],
            [axisY.x, axisY.y, 0],
        ]);
    }
}
class MartixA2D {
    constructor(data) {
        if (data) {
            this[11] = data[0][0];
            this[12] = data[0][1];
            this[21] = data[1][0];
            this[22] = data[1][1];
        }
    }
    clone() {
        return new MartixA2D([
            [this[11], this[12]],
            [this[21], this[22]]
        ]);
    }
}
export class LinearEquation2D {
    constructor(A, b) {
        if (A instanceof Array)
            this.A = new MartixA2D(A);
        else
            this.A = A.clone();
        if (b instanceof Array)
            this.b = new Vector2D(b[0], b[1]);
        else
            this.b = b.clone();
    }
    get detA() {
        return this.A[11] * this.A[22] - this.A[12] * this.A[21];
    }
    solve() {
        const det = this.detA;
        if (Math.abs(det) < 1e-6)
            return null;
        return new Vector2D((this.b.x * this.A[22] - this.b.y * this.A[12]) / det, (this.b.y * this.A[11] - this.b.x * this.A[21]) / det);
    }
}
export function angle(angle) {
    return angle * (Math.PI / 180);
}
export function cut(n) {
    return Math.abs(n) < 1e-1 ? 0 : n;
}
export function zero(number) {
    return Math.abs(number) < 1e-6;
}
export function rt(angle) {
    return Math.abs(Math.tan(angle)) > 1e15;
}
export function bound(value, min, max) {
    return Math.min(max, Math.max(value, min));
}
export class Bezier2D {
    constructor(points) {
        this.func = null;
        if (!points)
            this.points = [];
        else if (points[0] instanceof Vector2D)
            this.points = points.map(point => point.clone());
        else
            this.points = points.map(([x, y]) => new Vector2D(x, y));
    }
    add(x, y) {
        if (x instanceof Vector2D)
            this.points.push(x.clone());
        else if (typeof x === 'number')
            this.points.push(new Vector2D(x, y));
        else
            this.points.push(Vector2D.of(x));
        return this;
    }
    build() {
        if (!this.points.length)
            throw new Error('Invalid Bezier2D');
        let content = 'const t = arguments[0], points = arguments[1]; const _t = 1 - t;', core = [];
        for (let i = 0; i < this.points.length; i++)
            core.push(`${Bezier2D.C(this.points.length - 1, i)} * points[${i}][mark] * ${new Array(this.points.length - 1 - i).fill('_t').join(' * ') || '1'} * ${new Array(i).fill('t').join(' * ') || '1'}`);
        const expression = core.join(' + ').replaceAll('1 * ', '').replaceAll(' * 1', '');
        content += `return [${expression.replaceAll('[mark]', '.x')}, ${expression.replaceAll('[mark]', '.y')}]`;
        this.func = new Function(content);
        return this;
    }
    lerp(process) {
        if (process < 0 || process > 1)
            return null;
        return Vector2D.of(this.func?.(process, this.points));
    }
    static C(n, k) {
        if (k < 0 || k > n)
            return 0;
        k = Math.min(k, n - k);
        let r = 1;
        for (let i = 1; i <= k; i++)
            r = r * (n - k + i) / i;
        return Math.round(r);
    }
}
