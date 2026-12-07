// @ts-nocheck
import { trim } from './basic.js'

export class RouteParseError extends Error {
    public constructor() {
        super('Failed to parse the route')
    }
}

export interface IRouteCommand {
    match(data: string): boolean
    source: string
    field?: string
}

export interface IRouteCommandParser {
    parse(command: string): IRouteCommand
    get placeholder(): IRouteCommand
}

export class RouteCommandImpl implements IRouteCommand {
    private regex?: RegExp
    public field?: string
    public source: string

    public constructor(source: string, regex?: RegExp, field?: string) {
        this.regex = regex
        this.field = field
        this.source = source
    }

    public match(data: string): boolean {
        if (this.regex) {
            if (!this.regex.test(data)) return false
        }
        return !data || typeof this.source !== 'string' || Boolean(this.field) || data === this.source
    }
}

export class RouteCommandParserImpl implements IRouteCommandParser {
    private static placeholder = new RouteCommandImpl(null)

    public parse(command: string): IRouteCommand {
        if (command.startsWith(':')) {
            let name: string = null
            const p = command.indexOf('@')
            if (p < 0) name = command.slice(1)
            else name = command.slice(1, p)
            if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name)) throw new RouteParseError()
            return new RouteCommandImpl(command, p < 0 ? null : new RegExp(command.slice(p + 1)), name)
        }
        else return new RouteCommandImpl(command)
    }

    public get placeholder(): IRouteCommand {
        return RouteCommandParserImpl.placeholder
    }
}

export enum RouteParserPolicy {
    none = 0, end, any, more
}

export class RouteParser {
    public separator: string
    public placeholder: string
    public commandparser: IRouteCommandParser

    public constructor() {
        this.separator = '/'
        this.placeholder = '**'
        this.commandparser = new RouteCommandParserImpl()
    }

    public parse(route: string): { pattern: IRouteCommand[], policy: RouteParserPolicy } {
        if (!route) return { pattern: [], policy: RouteParserPolicy.any }
        let policy = RouteParserPolicy.any
        switch (route[route.length - 1]) {
            case '!':
                policy = RouteParserPolicy.end
                break
            case '+':
                policy = RouteParserPolicy.more
                break
        }
        if (policy !== RouteParserPolicy.any) route = route.slice(0, -1)
        if (route.startsWith(this.separator)) route = route.slice(this.separator.length)
        if (!route) return { pattern: [], policy }
        const items = route.split(this.separator), pattern: IRouteCommand[] = []
        for (const item of items) {
            pattern.push(item === this.placeholder ? this.commandparser.placeholder : this.commandparser.parse(item))
        }
        return { pattern, policy }
    }
}

export interface RouteHandlerI<Fields extends Record<string, string> = Record<string, string>> {
    fields: Fields
    rest: string
}

export type RouteHandler<Parameters extends any[] = any[], Return = any> = (ifs: RouteHandlerI, ...args: Parameters) => Return

export class RouterNode {
    public command: IRouteCommand
    public policy: RouteParserPolicy
    public children: Map<string, RouterNode>
    public handler: RouteHandler

    public constructor() {
        this.command = null
        this.policy = RouteParserPolicy.none
        this.children = new Map()
    }
}

export class Router {
    private metadata: { route: { pattern: IRouteCommand[], policy: RouteParserPolicy }, fn: RouteHandler }[]
    private parser: RouteParser
    private routes: RouterNode

    public constructor(parser: RouteParser) {
        this.metadata = []
        this.parser = parser
    }

    public define(route: string, fn: RouteHandler) {
        this.metadata.push({ route: this.parser.parse(trim(route, this.parser.separator)), fn })
    }

    public map(route: string): MethodDecorator {
        const router = this
        return function (target: object, _propertyKey: string | symbol, descriptor: PropertyDescriptor): void {
            const fn = descriptor.value as Function
            router.define(route, fn.bind(target))
        }
    }

    private route0(items: string[], count: number, stack: RouterNode[]): boolean {
        const ref = stack[stack.length - 1]
        if (count >= items.length) {
            return Boolean(ref.handler && ref.policy && ref.policy !== RouteParserPolicy.more)
        }
        const item = items[count]
        // string
        let next = ref.children.get(item)
        const valid = next?.command.match(item)
        if (next && !valid) next = null
        const handle = (node: RouterNode) => {
            if (count + 1 < items.length) {
                stack.push(node)
                const found = this.route0(items, count + 1, stack)
                if (found) return true
            }
            else if (node.handler && node.policy && node.policy !== RouteParserPolicy.more) {
                stack.push(node)
                return true
            }
            return false
        }
        if (next && handle(next)) return true
        // pattern
        for (const [key, child] of ref.children) {
            if (key === item) continue
            if (child.command.match(item) && handle(child)) return true
        }
        // no child found
        const found = ref.handler && ref.policy && ref.policy !== RouteParserPolicy.end
        if (!found) stack.pop()
        return found
    }

    public route(path: string, ...args: any[]): boolean {
        path = trim(path, this.parser.separator)
        if (path.startsWith(this.parser.separator)) path = path.slice(this.parser.separator.length)
        const items = path ? path.split(this.parser.separator) : []
        const stack: RouterNode[] = [this.routes]
        const found = this.route0(items, 0, stack)
        if (!found) return false
        const ifs: RouteHandlerI = {
            fields: {},
            rest: this.parser.separator + items.slice(stack.length - 1).join(this.parser.separator)
        }
        stack.forEach((node, i) => i && node?.command?.field && (ifs.fields[node.command.field] = items[i - 1]))
        stack[stack.length - 1].handler(ifs, ...args)
        return true
    }

    public create(): void {
        this.routes = new RouterNode()
        for (const def of this.metadata) if (!def.route.pattern.length) {
            this.routes.policy = def.route.policy
            this.routes.handler = def.fn
        }
        else {
            let ref = this.routes
            for (let i = 0; i < def.route.pattern.length; i++) {
                const item = def.route.pattern[i].source
                let next = ref.children.get(item)
                if (!next) {
                    next = new RouterNode()
                    next.command = def.route.pattern[i]
                    ref.children.set(item, next)
                }
                ref = next
            }
            ref.handler = def.fn
            ref.policy = def.route.policy
        }
    }
}