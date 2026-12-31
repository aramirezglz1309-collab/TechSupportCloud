// El alias t siempre corresponde a tickets. El actor proviene del JWT verificado.
module.exports = function scope(actor, args) {
    if (actor.role === 'Administrador') return '1=1';
    args.push(actor.id);
    if (actor.role !== 'Tecnico') return 't.user_id=?';
    args.push(actor.id);
    return '(t.user_id=? OR t.assigned_to=?)';
};
