export type Vector2View = readonly [number, number]

export interface Vector2DView {
    x: number
    y: number
}

export interface SizeView {
    width: number
    height: number
}

export class Vector2D {
    public x: number
    public y: number

    public constructor()
    public constructor(angle: number)
    public constructor(vector: Vector2View)
    public constructor(x: number, y: number)

    public constructor(x?: number | Vector2View, y?: number) {
        if (x instanceof Array) {
            this.x = x[0]
            this.y = x[1]
        }
        else if (typeof x === 'number') {
            if (typeof y === 'number') {
                this.x = x
                this.y = y
            }
            else {
                this.x = Math.cos(x)
                this.y = Math.sin(x)
            }
        }
        else this.zero()
    }

    public clone(): Vector2D {
        return new Vector2D(this.x, this.y)
    }

    public set(vector: Vector2DView): this {
        this.x = vector.x
        this.y = vector.y
        return this
    }

    public add(vector: Vector2D): Vector2D {
        return new Vector2D(this.x + vector.x, this.y + vector.y)
    }

    public sub(vector: Vector2D): Vector2D {
        return new Vector2D(this.x - vector.x, this.y - vector.y)
    }

    public mul(scaler: number): Vector2D {
        return new Vector2D(this.x * scaler, this.y * scaler)
    }

    public div(scaler: number): Vector2D {
        return new Vector2D(this.x / scaler, this.y / scaler)
    }

    public dot(vector: Vector2D): number {
        return this.x * vector.x + this.y * vector.y
    }

    public get mag2(): number {
        return this.x ** 2 + this.y ** 2
    }

    public get mag(): number {
        return Math.sqrt(this.mag2)
    }

    public dist(vector: Vector2D): number {
        return Math.sqrt((this.x - vector.x) ** 2 + (this.y - vector.y) ** 2)
    }

    public unit(): Vector2D {
        return this.div(this.mag)
    }

    // default: vector = (1, 0)
    public angle(vector: Vector2D = new Vector2D(1, 0)): number {
        return Math.acos(this.dot(vector) / (this.mag ** 2))
    }

    public inverse(): Vector2D {
        return new Vector2D(-this.x, -this.y)
    }

    public lateral(): Vector2D {
        return new Vector2D(-this.y, this.x)
    }

    public transform(matrix: TransformationMatrix2D): Vector2D {
        return new Vector2D(
            this.x * matrix.data[0][0] + this.y * matrix.data[0][1] + matrix.data[0][2],
            this.x * matrix.data[1][0] + this.y * matrix.data[1][1] + matrix.data[1][2]
        )
    }

    public zero(): void {
        this.x = 0
        this.y = 0
    }

    public map(fn: (n: number) => number): Vector2D {
        return new Vector2D(fn(this.x), fn(this.y))
    }

    public equal(vector: Vector2D): boolean {
        return this.x === vector.x && this.y === vector.y
    }

    public static of(x: number, y: number): Vector2D
    public static of(o: Vector2D | Vector2DView | SizeView | Vector2View): Vector2D

    public static of(o: Vector2D | Vector2DView | SizeView | Vector2View | number, n?: number): Vector2D {
        if (typeof o === 'number') return new Vector2D(o, n)
        if (!o) return null
        if (o instanceof Vector2D) return o.clone()
        else if (o instanceof Array) return new Vector2D(o[0], o[1])
        return 'x' in o ? new Vector2D(o.x, o.y) : new Vector2D(o.width, o.height)
    }

    public static lerp(a: Vector2D, b: Vector2D, process: number): Vector2D {
        return new Vector2D(
            a.x + (b.x - a.x) * process,
            a.y + (b.y - a.y) * process
        )
    }
}

export type Matrix_2_2View = readonly [Vector2View, Vector2View]

export function det2D(matrix: Matrix_2_2View) {
    return matrix[0][0] * matrix[1][1] - matrix[0][1] * matrix[1][0]
}

export type TransformationMatrix2DView = readonly [[number, number, number], [number, number, number]]

// 3 * 2 square matrix
export class TransformationMatrix2D {
    public data: TransformationMatrix2DView

    public constructor()
    public constructor(rows: TransformationMatrix2DView)

    public constructor(matrix?: TransformationMatrix2DView) {
        if (matrix) this.data = matrix.map(row => row.slice()) as any
        else this.data = [
            [1, 0, 0],
            [0, 1, 0]
        ]
    }

    public clone(): TransformationMatrix2D {
        return new TransformationMatrix2D(this.data)
    }

    public mul(matrix: TransformationMatrix2D): TransformationMatrix2D {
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
        ])
    }

    public get det(): number {
        return det2D(this.data as any)
    }

    public inverse(): TransformationMatrix2D {
        const det = this.det
        if (det === 0) return null
        const result = new TransformationMatrix2D([
            [
                this.data[1][1],
                - this.data[0][1],
                this.data[0][1] * this.data[1][2] - this.data[0][2] * this.data[1][1]
            ],
            [
                - this.data[1][0],
                this.data[0][0],
                this.data[0][2] * this.data[1][0] - this.data[0][0] * this.data[1][2]
            ]
        ])
        for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) result.data[i][j] /= det
        return result
    }

    public static rotate(angle: number): TransformationMatrix2D
    public static rotate(angle: number, point: Vector2D): TransformationMatrix2D

    public static rotate(angle: number, point?: Vector2D): TransformationMatrix2D {
        if (point) return this.move(point).mul(this.rotate(angle)).mul(this.move(point.inverse()))
        const s = Math.sin(angle), c = Math.cos(angle)
        return new TransformationMatrix2D([
            [c, -s, 0],
            [s, c, 0]
        ])
    }

    public static move(movement: Vector2D): TransformationMatrix2D {
        return new TransformationMatrix2D([
            [1, 0, movement.x],
            [0, 1, movement.y]
        ])
    }

    public static scale(scaler: Vector2D): TransformationMatrix2D
    public static scale(scaler: Vector2D, point: Vector2D): TransformationMatrix2D

    public static scale(scaler: Vector2D, point?: Vector2D): TransformationMatrix2D {
        if (point) return this.move(point).mul(this.scale(scaler)).mul(this.move(point.inverse()))
        return new TransformationMatrix2D([
            [scaler.x, 0, 0],
            [0, scaler.y, 0]
        ])
    }

    public static map(axisX: Vector2D, axisY: Vector2D): TransformationMatrix2D {
        return new TransformationMatrix2D([
            [axisX.x, axisX.y, 0],
            [axisY.x, axisY.y, 0],
        ])
    }
}

class MartixA2D {
    public 11: number
    public 12: number
    public 21: number
    public 22: number

    public constructor(data?: Matrix_2_2View) {
        if (data) {
            this[11] = data[0][0]
            this[12] = data[0][1]
            this[21] = data[1][0]
            this[22] = data[1][1]
        }
    }

    public clone(): MartixA2D {
        return new MartixA2D([
            [this[11], this[12]],
            [this[21], this[22]]
        ])
    }
}

export class LinearEquation2D {
    private A: MartixA2D
    private b: Vector2D

    public constructor(A: MartixA2D | Matrix_2_2View, b: Vector2D | number[]) {
        if (A instanceof Array) this.A = new MartixA2D(A)
        else this.A = A.clone()
        if (b instanceof Array) this.b = new Vector2D(b[0], b[1])
        else this.b = b.clone()
    }

    public get detA(): number {
        return this.A[11] * this.A[22] - this.A[12] * this.A[21]
    }

    public solve(): Vector2D {
        const det = this.detA
        if (Math.abs(det) < 1e-6) return null
        return new Vector2D(
            (this.b.x * this.A[22] - this.b.y * this.A[12]) / det,
            (this.b.y * this.A[11] - this.b.x * this.A[21]) / det
        )
    }
}

export function angle(angle: number): number {
    return angle * (Math.PI / 180)
}

export function cut(n: number): number {
    return Math.abs(n) < 1e-1 ? 0 : n
}

export function zero(number: number): boolean {
    return Math.abs(number) < 1e-6
}

export function rt(angle: number): boolean {
    return Math.abs(Math.tan(angle)) > 1e15
}

export function bound(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(value, min))
}

export class Bezier2D {
    private points: Vector2D[]
    private func: (t: number, points: Vector2DView[]) => Vector2View

    public constructor(points?: Vector2D[] | Vector2View[]) {
        this.func = null
        if (!points) this.points = []
        else if (points[0] instanceof Vector2D) this.points = (points as Vector2D[]).map(point => point.clone())
        else this.points = (points as Vector2View[]).map(([x, y]) => new Vector2D(x, y))
    }

    public add(x: number, y: number): this
    public add(point: Vector2D | Vector2View): this

    public add(x: Vector2D | Vector2View | number, y?: number): this {
        if (x instanceof Vector2D) this.points.push(x.clone())
        else if (typeof x === 'number') this.points.push(new Vector2D(x, y))
        else this.points.push(Vector2D.of(x))
        return this
    }

    public build(): this {
        if (!this.points.length) throw new Error('Invalid Bezier2D')
        let content = 'const t = arguments[0], points = arguments[1]; const _t = 1 - t;', core = []
        for (let i = 0; i < this.points.length; i++) core.push(
            `${Bezier2D.C(this.points.length - 1, i)} * points[${i}][mark] * ${new Array(this.points.length - 1 - i).fill('_t').join(' * ') || '1'} * ${new Array(i).fill('t').join(' * ') || '1'}`
        )
        const expression = core.join(' + ').replaceAll('1 * ', '').replaceAll(' * 1', '')
        content += `return [${expression.replaceAll('[mark]', '.x')}, ${expression.replaceAll('[mark]', '.y')}]`
        this.func = new Function(content) as any
        return this
    }

    public lerp(process: number): Vector2D {
        if (process < 0 || process > 1) return null
        return Vector2D.of(this.func?.(process, this.points))
    }

    public static C(n: number, k: number): number {
        if (k < 0 || k > n) return 0
        k = Math.min(k, n - k)
        let r = 1
        for (let i = 1; i <= k; i++) r = r * (n - k + i) / i
        return Math.round(r)
    }
}