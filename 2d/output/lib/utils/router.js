// @ts-nocheck
import { trim } from './basic.js';
export class RouteParseError extends Error {
    constructor() {
        super('Failed to parse the route');
    }
}
export class RouteCommandImpl {
    constructor(source, regex, field) {
        this.regex = regex;
        this.field = field;
        this.source = source;
    }
    match(data) {
        if (this.regex) {
            if (!this.regex.test(data))
                return false;
        }
        return !data || typeof this.source !== 'string' || Boolean(this.field) || data === this.source;
    }
}
export class RouteCommandParserImpl {
    parse(command) {
        if (command.startsWith(':')) {
            let name = null;
            const p = command.indexOf('@');
            if (p < 0)
                name = command.slice(1);
            else
                name = command.slice(1, p);
            if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name))
                throw new RouteParseError();
            return new RouteCommandImpl(command, p < 0 ? null : new RegExp(command.slice(p + 1)), name);
        }
        else
            return new RouteCommandImpl(command);
    }
    get placeholder() {
        return RouteCommandParserImpl.placeholder;
    }
}
RouteCommandParserImpl.placeholder = new RouteCommandImpl(null);
export var RouteParserPolicy;
(function (RouteParserPolicy) {
    RouteParserPolicy[RouteParserPolicy["none"] = 0] = "none";
    RouteParserPolicy[RouteParserPolicy["end"] = 1] = "end";
    RouteParserPolicy[RouteParserPolicy["any"] = 2] = "any";
    RouteParserPolicy[RouteParserPolicy["more"] = 3] = "more";
})(RouteParserPolicy || (RouteParserPolicy = {}));
export class RouteParser {
    constructor() {
        this.separator = '/';
        this.placeholder = '**';
        this.commandparser = new RouteCommandParserImpl();
    }
    parse(route) {
        if (!route)
            return { pattern: [], policy: RouteParserPolicy.any };
        let policy = RouteParserPolicy.any;
        switch (route[route.length - 1]) {
            case '!':
                policy = RouteParserPolicy.end;
                break;
            case '+':
                policy = RouteParserPolicy.more;
                break;
        }
        if (policy !== RouteParserPolicy.any)
            route = route.slice(0, -1);
        if (route.startsWith(this.separator))
            route = route.slice(this.separator.length);
        if (!route)
            return { pattern: [], policy };
        const items = route.split(this.separator), pattern = [];
        for (const item of items) {
            pattern.push(item === this.placeholder ? this.commandparser.placeholder : this.commandparser.parse(item));
        }
        return { pattern, policy };
    }
}
export class RouterNode {
    constructor() {
        this.command = null;
        this.policy = RouteParserPolicy.none;
        this.children = new Map();
    }
}
export class Router {
    constructor(parser) {
        this.metadata = [];
        this.parser = parser;
    }
    define(route, fn) {
        this.metadata.push({ route: this.parser.parse(trim(route, this.parser.separator)), fn });
    }
    map(route) {
        const router = this;
        return function (target, _propertyKey, descriptor) {
            const fn = descriptor.value;
            router.define(route, fn.bind(target));
        };
    }
    route0(items, count, stack) {
        const ref = stack[stack.length - 1];
        if (count >= items.length) {
            return Boolean(ref.handler && ref.policy && ref.policy !== RouteParserPolicy.more);
        }
        const item = items[count];
        // string
        let next = ref.children.get(item);
        const valid = next?.command.match(item);
        if (next && !valid)
            next = null;
        const handle = (node) => {
            if (count + 1 < items.length) {
                stack.push(node);
                const found = this.route0(items, count + 1, stack);
                if (found)
                    return true;
            }
            else if (node.handler && node.policy && node.policy !== RouteParserPolicy.more) {
                stack.push(node);
                return true;
            }
            return false;
        };
        if (next && handle(next))
            return true;
        // pattern
        for (const [key, child] of ref.children) {
            if (key === item)
                continue;
            if (child.command.match(item) && handle(child))
                return true;
        }
        // no child found
        const found = ref.handler && ref.policy && ref.policy !== RouteParserPolicy.end;
        if (!found)
            stack.pop();
        return found;
    }
    route(path, ...args) {
        path = trim(path, this.parser.separator);
        if (path.startsWith(this.parser.separator))
            path = path.slice(this.parser.separator.length);
        const items = path ? path.split(this.parser.separator) : [];
        const stack = [this.routes];
        const found = this.route0(items, 0, stack);
        if (!found)
            return false;
        const ifs = {
            fields: {},
            rest: this.parser.separator + items.slice(stack.length - 1).join(this.parser.separator)
        };
        stack.forEach((node, i) => i && node?.command?.field && (ifs.fields[node.command.field] = items[i - 1]));
        stack[stack.length - 1].handler(ifs, ...args);
        return true;
    }
    create() {
        this.routes = new RouterNode();
        for (const def of this.metadata)
            if (!def.route.pattern.length) {
                this.routes.policy = def.route.policy;
                this.routes.handler = def.fn;
            }
            else {
                let ref = this.routes;
                for (let i = 0; i < def.route.pattern.length; i++) {
                    const item = def.route.pattern[i].source;
                    let next = ref.children.get(item);
                    if (!next) {
                        next = new RouterNode();
                        next.command = def.route.pattern[i];
                        ref.children.set(item, next);
                    }
                    ref = next;
                }
                ref.handler = def.fn;
                ref.policy = def.route.policy;
            }
    }
}
