// @ts-nocheck
type ObjectMemberBasicType = 'number' | 'string' | 'boolean' | 'function' | ObjectTypeDefinition
type ObjectMemberType = ObjectMemberBasicType | [ObjectMemberType]
type ObjectTypeDefinition = { [key: string]: ObjectMemberType }

export type ObjectArrayTypeDefinition = ObjectTypeDefinition | [ObjectMemberType]

export function checkArrayType(o: any[], def: ObjectMemberType, stack: string[]): boolean {
    if (!(o instanceof Array)) return false
    stack.push('[<index>]')
    if (typeof def === 'object') {
        if (def instanceof Array) {
            for (const it of o) if (!checkArrayType(it, def[0], stack)) return false
        }
        else for (const it of o) if (!checkObjectType(it, def, stack)) return false
    }
    else for (const it of o) if (typeof it !== def) return false
    stack.pop()
    return true
}

export function checkObjectType(o: object, def: ObjectTypeDefinition, stack: string[]): boolean {
    if (typeof o !== 'object') return false
    for (const key in def) {
        const type = def[key]
        stack.push(`[${JSON.stringify(key)}]`)
        if (typeof type === 'object') {
            if (type instanceof Array) {
                if (!checkArrayType(o[key], type[0], stack)) return false
            }
            else if (!checkObjectType(o[key], type, stack)) return false
        }
        else if (typeof o[key] !== type) return false
        stack.pop()
    }
    return true
}

function validNumber(value: any): boolean {
    return typeof value === 'number' && !Number.isNaN(value)
}

export class Ensurement {
    public onerror: (e: Error) => void = e => { throw e }

    private buffer: Map<Function, ((args: any[]) => void)[]> = new Map()

    private createChecker(check: (param: any, index: number) => void): ParameterDecorator {
        const buffer = this.buffer
        return function (target: object, propertyKey: string | symbol, parameterIndex: number): void {
            const fn = target[propertyKey]
            if (!buffer.has(fn)) buffer.set(fn, [])
            // improve in closure
            const index = parameterIndex
            buffer.get(fn).push(args => check(args[index], index))
        }
    }

    private createCorrector(correct: (param: any, index: number) => any): ParameterDecorator {
        const buffer = this.buffer
        return function (target: object, propertyKey: string | symbol, parameterIndex: number): void {
            const fn = target[propertyKey]
            if (!buffer.has(fn)) buffer.set(fn, [])
            // improve in closure
            const index = parameterIndex
            buffer.get(fn).push(args => args[index] = correct(args[index], index))
        }
    }

    public readonly required = this.createChecker((param, index) => {
        if (typeof param === 'undefined' || typeof param === 'object' && !param) {
            this.onerror(new Error(`The parameter [${index}] is required`))
        }
    })

    public require(check: (value: any) => boolean): ParameterDecorator {
        return this.createChecker((param, index) => {
            if (!check(param)) {
                this.onerror(new Error(`The parameter [${index}] failed inspection`))
            }
        })
    }

    public readonly string = this.createChecker((param, index) => {
        if (typeof param !== 'string') {
            this.onerror(new Error(`The parameter [${index}] is required to be a string`))
        }
    })

    public readonly number = this.createChecker((param, index) => {
        if (!validNumber(param)) {
            this.onerror(new Error(`The parameter [${index}] is required to be a number`))
        }
    })

    public readonly integer = this.createChecker((param, index) => {
        if (!Number.isInteger(param)) {
            this.onerror(new Error(`The parameter [${index}] is required to be an integer`))
        }
    })

    public readonly positive = this.createChecker((param, index) => {
        if (!validNumber(param) || param <= 0) {
            this.onerror(new Error(`The parameter [${index}] is required to be a positive number`))
        }
    })

    public readonly nonzero = this.createChecker((param, index) => {
        if (!validNumber(param) || param === 0) {
            this.onerror(new Error(`The parameter [${index}] is required to be a nonzero number`))
        }
    })

    public formatted(regex: RegExp): ParameterDecorator {
        return this.createChecker((param, index) => {
            if (typeof param !== 'string' || !regex.test(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be matched to a regex`))
            }
        })
    }

    public bounded(min: number, max: number): ParameterDecorator {
        return this.createChecker((param, index) => {
            if (!validNumber(param) || param < min || param > max) {
                this.onerror(new Error(`The parameter [${index}] is required to be in [${min},${max}]`))
            }
        })
    }

    public bound(min: number, max: number): ParameterDecorator {
        return this.createCorrector((param, index) => {
            if (!validNumber(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be a number`))
            }
            return Math.min(max, Math.max(param, min))
        })
    }

    public own(...keys: string[]): ParameterDecorator {
        return this.createChecker((param, index) => {
            if (typeof param !== 'object' || !param) {
                this.onerror(new Error(`The parameter [${index}] is required to be an object`))
            }
            else for (const key of keys) {
                if (!Reflect.has(param, key)) {
                    this.onerror(new Error(`The parameter [${index}] is required to have the property '${key}'`))
                }
            }
        })
    }

    public frame(type: ObjectArrayTypeDefinition): ParameterDecorator {
        return this.createChecker(type instanceof Array ? (param, index) => {
            const stack = []
            if (!checkArrayType(param, type[0], stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`))
            }
        } : (param, index) => {
            const stack = []
            if (!checkObjectType(param, type, stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`))
            }
        })
    }

    public enum(values: (string | number)[]): ParameterDecorator {
        return this.createChecker((param, index) => {
            if (!values.includes(param)) {
                this.onerror(new Error(`The parameter [${index}] is not a valid enum value`))
            }
        })
    }

    /** this method requires a string parameter */
    public json(type: ObjectArrayTypeDefinition): ParameterDecorator {
        return this.createCorrector(type instanceof Array ? (param, index) => {
            try { param = JSON.parse(param) }
            catch (e) { this.onerror(e) }
            const stack = []
            if (!checkArrayType(param, type[0], stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`))
            }
            return param
        } : (param, index) => {
            try { param = JSON.parse(param) }
            catch (e) { this.onerror(e) }
            const stack = []
            if (!checkObjectType(param, type, stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`))
            }
            return param
        })
    }

    /** all the decorators will be called in the order they appear */
    public readonly validate = (target: object, propertyKey: string | symbol, descriptor: PropertyDescriptor) => {
        const fn = descriptor.value as Function
        const processors = this.buffer.get(target[propertyKey]) || []
        this.buffer.delete(fn)
        // set the order
        processors.reverse()
        descriptor.value = function (...args: any[]) {
            for (const processor of processors) processor(args)
            return fn.apply(this, args)
        }
        return descriptor
    }
}