export function checkArrayType(o, def, stack) {
    if (!(o instanceof Array))
        return false;
    stack.push('[<index>]');
    if (typeof def === 'object') {
        if (def instanceof Array) {
            for (const it of o)
                if (!checkArrayType(it, def[0], stack))
                    return false;
        }
        else
            for (const it of o)
                if (!checkObjectType(it, def, stack))
                    return false;
    }
    else
        for (const it of o)
            if (typeof it !== def)
                return false;
    stack.pop();
    return true;
}
export function checkObjectType(o, def, stack) {
    if (typeof o !== 'object')
        return false;
    for (const key in def) {
        const type = def[key];
        stack.push(`[${JSON.stringify(key)}]`);
        if (typeof type === 'object') {
            if (type instanceof Array) {
                if (!checkArrayType(o[key], type[0], stack))
                    return false;
            }
            else if (!checkObjectType(o[key], type, stack))
                return false;
        }
        else if (typeof o[key] !== type)
            return false;
        stack.pop();
    }
    return true;
}
function validNumber(value) {
    return typeof value === 'number' && !Number.isNaN(value);
}
export class Ensurement {
    constructor() {
        this.onerror = e => { throw e; };
        this.buffer = new Map();
        this.required = this.createChecker((param, index) => {
            if (typeof param === 'undefined' || typeof param === 'object' && !param) {
                this.onerror(new Error(`The parameter [${index}] is required`));
            }
        });
        this.string = this.createChecker((param, index) => {
            if (typeof param !== 'string') {
                this.onerror(new Error(`The parameter [${index}] is required to be a string`));
            }
        });
        this.number = this.createChecker((param, index) => {
            if (!validNumber(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be a number`));
            }
        });
        this.integer = this.createChecker((param, index) => {
            if (!Number.isInteger(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be an integer`));
            }
        });
        this.positive = this.createChecker((param, index) => {
            if (!validNumber(param) || param <= 0) {
                this.onerror(new Error(`The parameter [${index}] is required to be a positive number`));
            }
        });
        this.nonzero = this.createChecker((param, index) => {
            if (!validNumber(param) || param === 0) {
                this.onerror(new Error(`The parameter [${index}] is required to be a nonzero number`));
            }
        });
        /** all the decorators will be called in the order they appear */
        this.validate = (target, propertyKey, descriptor) => {
            const fn = descriptor.value;
            const processors = this.buffer.get(target[propertyKey]) || [];
            this.buffer.delete(fn);
            // set the order
            processors.reverse();
            descriptor.value = function (...args) {
                for (const processor of processors)
                    processor(args);
                return fn.apply(this, args);
            };
            return descriptor;
        };
    }
    createChecker(check) {
        const buffer = this.buffer;
        return function (target, propertyKey, parameterIndex) {
            const fn = target[propertyKey];
            if (!buffer.has(fn))
                buffer.set(fn, []);
            // improve in closure
            const index = parameterIndex;
            buffer.get(fn).push(args => check(args[index], index));
        };
    }
    createCorrector(correct) {
        const buffer = this.buffer;
        return function (target, propertyKey, parameterIndex) {
            const fn = target[propertyKey];
            if (!buffer.has(fn))
                buffer.set(fn, []);
            // improve in closure
            const index = parameterIndex;
            buffer.get(fn).push(args => args[index] = correct(args[index], index));
        };
    }
    require(check) {
        return this.createChecker((param, index) => {
            if (!check(param)) {
                this.onerror(new Error(`The parameter [${index}] failed inspection`));
            }
        });
    }
    formatted(regex) {
        return this.createChecker((param, index) => {
            if (typeof param !== 'string' || !regex.test(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be matched to a regex`));
            }
        });
    }
    bounded(min, max) {
        return this.createChecker((param, index) => {
            if (!validNumber(param) || param < min || param > max) {
                this.onerror(new Error(`The parameter [${index}] is required to be in [${min},${max}]`));
            }
        });
    }
    bound(min, max) {
        return this.createCorrector((param, index) => {
            if (!validNumber(param)) {
                this.onerror(new Error(`The parameter [${index}] is required to be a number`));
            }
            return Math.min(max, Math.max(param, min));
        });
    }
    own(...keys) {
        return this.createChecker((param, index) => {
            if (typeof param !== 'object' || !param) {
                this.onerror(new Error(`The parameter [${index}] is required to be an object`));
            }
            else
                for (const key of keys) {
                    if (!Reflect.has(param, key)) {
                        this.onerror(new Error(`The parameter [${index}] is required to have the property '${key}'`));
                    }
                }
        });
    }
    frame(type) {
        return this.createChecker(type instanceof Array ? (param, index) => {
            const stack = [];
            if (!checkArrayType(param, type[0], stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`));
            }
        } : (param, index) => {
            const stack = [];
            if (!checkObjectType(param, type, stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`));
            }
        });
    }
    enum(values) {
        return this.createChecker((param, index) => {
            if (!values.includes(param)) {
                this.onerror(new Error(`The parameter [${index}] is not a valid enum value`));
            }
        });
    }
    /** this method requires a string parameter */
    json(type) {
        return this.createCorrector(type instanceof Array ? (param, index) => {
            try {
                param = JSON.parse(param);
            }
            catch (e) {
                this.onerror(e);
            }
            const stack = [];
            if (!checkArrayType(param, type[0], stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`));
            }
            return param;
        } : (param, index) => {
            try {
                param = JSON.parse(param);
            }
            catch (e) {
                this.onerror(e);
            }
            const stack = [];
            if (!checkObjectType(param, type, stack)) {
                this.onerror(new Error(`The parameter [${index}]${stack.join('')} is invalid`));
            }
            return param;
        });
    }
}
