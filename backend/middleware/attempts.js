// Ventana por IP y operación. Cuenta intentos en curso y fallidos en este proceso.
module.exports = function attempts(limit, windowMs, now = Date.now) {
    const entries = new Map();
    let cleanup = 0;
    return (req,res,next) => {
        const time = now();
        if (time >= cleanup) {
            for (const [key,row] of entries) if (row.until <= time) entries.delete(key);
            cleanup = time + windowMs;
        }
        let row = entries.get(req.ip);
        if (!row || row.until <= time) {
            row = {count:0, until:time + windowMs};
            entries.set(req.ip,row);
        }
        if (row.count >= limit) {
            res.set('Retry-After',String(Math.ceil((row.until-time)/1000)));
            return res.status(429).json({success:false,message:'Demasiados intentos. Espera un minuto e inténtalo nuevamente.'});
        }
        row.count++;
        res.once('finish', () => {
            if (res.statusCode < 400 || res.statusCode >= 500) row.count--;
        });
        next();
    };
};
