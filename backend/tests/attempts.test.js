const {test} = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const attempts = require('../middleware/attempts');

test('Límite por IP, recuperación de la ventana y éxitos sin penalización', () => {
    let time = 0;
    const limit = attempts(2,60000,() => time);
    function request(ip, status) {
        const res = Object.assign(new EventEmitter(), {
            set(key,value) { this[key] = value; },
            status(code) { this.statusCode = code; return this; },
            json(body) { this.body = body; }
        });
        limit({ip},res,() => {
            res.statusCode = status;
            res.emit('finish');
        });
        return res;
    }
    for (const status of [200,500,401,403]) assert.equal(request('a',status).statusCode,status);
    const blocked = request('a',200);
    assert.equal(blocked.statusCode,429);
    assert.equal(blocked['Retry-After'],'60');
    assert.equal(request('b',200).statusCode,200);
    time = 60000;
    assert.equal(request('a',200).statusCode,200);
});
