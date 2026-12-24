const constants = new Map([
    ['pi', Math.PI], ['π', Math.PI], ['e', Math.E],
    ['tau', 2 * Math.PI], ['τ', 2 * Math.PI],
    ['phi', (1 + Math.sqrt(5)) / 2], ['φ', (1 + Math.sqrt(5)) / 2],
    ['gamma', 0.5772156649015329]
]);
const functions = new Map([
    ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan],
    ['exp', Math.exp], ['ln', Math.log], ['log10', Math.log10],
    ['sqrt', Math.sqrt], ['abs', Math.abs], ['floor', Math.floor], ['ceil', Math.ceil]
]);

const decimal = /(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/;
const tokensPattern = new RegExp(decimal.source + String.raw`|log10|[a-z]+|\S`, 'g');

// Compile only the supported grammar. No JavaScript identifiers or property access.
export function expression(source, variable = null) {
    if (source.length > 256) throw new Error('Use at most 256 characters per expression.');
    const tokens = source.toLowerCase().replaceAll('−', '-').match(tokensPattern) ?? [];
    let index = 0;

    // Consume a matching token, leaving the cursor in place on a mismatch.
    function take(token) {
        if (tokens[index] !== token) return false;
        index++;
        return true;
    }

    function parentheses() {
        if (!take('(')) throw new Error('Expected “(” after the function name.');
        const value = sum();
        if (!take(')')) throw new Error('Expected a closing parenthesis.');
        return value;
    }

    function atom() {
        const token = tokens[index];
        if (token === '(') return parentheses();
        if (!token) throw new Error('Expected a number, variable or function.');
        index++;
        if (token === variable) return x => x;
        if (functions.has(token)) {
            const fn = functions.get(token), arg = parentheses();
            return x => fn(arg(x));
        }
        const value = constants.get(token) ?? Number(token);
        if (!Number.isFinite(value)) throw new Error('Unexpected “' + token + '”.' +
            (variable ? ' Use ' + variable + ' as the variable.' : ' Use constants only.'));
        return () => value;
    }

    // Exponentiation binds more tightly than a leading sign and associates to the right.
    function signed() {
        if (take('+')) return signed();
        if (take('-')) {
            const value = signed();
            return x => -value(x);
        }
        const base = atom();
        if (!take('^')) return base;
        const power = signed();
        return x => base(x) ** power(x);
    }

    function product() {
        let value = signed();
        while (index < tokens.length) {
            const divide = take('/');
            if (!divide && !take('*') && !/^[a-zπτφ(]/.test(tokens[index])) break;
            const left = value, right = signed();
            value = divide ? x => left(x) / right(x) : x => left(x) * right(x);
        }
        return value;
    }

    function sum() {
        let value = product();
        while (tokens[index] === '+' || tokens[index] === '-') {
            const add = tokens[index++] === '+';
            const left = value, right = product();
            value = add ? x => left(x) + right(x) : x => left(x) - right(x);
        }
        return value;
    }

    const evaluate = sum();
    if (index !== tokens.length) throw new Error('Unexpected “' + tokens[index] + '”.');
    return evaluate;
}

// Evaluate a numeric field with the formula grammar, allowing constants but no variables.
export function constant(source) {
    const value = expression(source)();
    if (!Number.isFinite(value)) throw new Error('Enter a finite value.');
    return value;
}
