function iniciarCRM(user) {
    const admin = user.role === 'Administrador';
    const root = document.getElementById('contenidoPrincipal');
    const nav = document.querySelector('.menu');
    nav.replaceChildren();
    nav.setAttribute('aria-label','Secciones');
    let seleccion = {};
    const aviso = el('p');
    aviso.setAttribute('role', 'status');
    const panel = el('div');
    root.append(aviso, panel);
    const carga = el('p');
    carga.setAttribute('role','status');
    root.prepend(carga);
    let pendientes = 0;

    function el(tipo, texto = '') {
        const node = document.createElement(tipo);
        node.textContent = texto;
        return node;
    }

    async function ejecutar(fn) {
        aviso.textContent = '';
        try { await fn(); }
        catch (error) { aviso.textContent = error.message; }
    }

        // SOLICITUDES HTTP DEL CRM
    async function api(path, method = 'GET', body) {

        const token = localStorage.getItem('token');

        // Verificar que existe una sesión
        if (!token) {
            cerrarSesion();
            throw new Error('Sesión no disponible.');
        }

        // Mostrar indicador de carga
        if (++pendientes === 1) {

            carga.textContent = method === 'GET'
                ? 'Cargando…'
                : 'Guardando…';
        }

        // Limitar el tiempo de espera de las consultas
        const controlador = new AbortController();

        const tiempoEspera = setTimeout(() => {
            controlador.abort();
        }, 20000);

        try {

            const respuesta = await fetch('/api/' + path, {

                method,

                cache: 'no-store',

                signal: controlador.signal,

                headers: {
                    Authorization: 'Bearer ' + token,
                    'Content-Type': 'application/json'
                },

                body: body === undefined
                    ? undefined
                    : JSON.stringify(body)
            });

            // Sesión inválida o expirada
            if (respuesta.status === 401) {

                cerrarSesion();

                throw new Error(
                    'Tu sesión ha expirado.'
                );
            }

            // Interpretar respuesta del servidor
            const data = await respuesta.json();

            if (!data || typeof data !== 'object' ||
                Array.isArray(data)) {

                throw new Error(
                    'El servidor devolvió una respuesta inválida.'
                );
            }

            // Cuenta desactivada
            if (data.code === 'INACTIVE_ACCOUNT') {

                cerrarSesion();

                throw new Error(
                    'Esta cuenta está desactivada.'
                );
            }

            // Demasiadas solicitudes
            if (respuesta.status === 429) {

                throw new Error(
                    'Demasiadas solicitudes. Inténtalo más tarde.'
                );
            }

            // Controlar errores de la API
            if (!respuesta.ok || data.success !== true) {

                throw new Error(
                    data.message ||
                    'No fue posible completar la operación.'
                );
            }

            // Confirmar operaciones de escritura
            if (method !== 'GET') {

                aviso.textContent =
                    data.message || 'Cambios guardados.';
            }

            return data;

        } catch (error) {

            // Solicitud cancelada por tiempo de espera
            if (error.name === 'AbortError') {

                throw new Error(
                    method === 'GET'
                        ? 'El servidor tardó demasiado en responder.'
                        : 'No se pudo confirmar la operación. Actualiza la información antes de volver a intentarlo.'
                );
            }

            // Error de conectividad
            if (error instanceof TypeError) {

                throw new Error(
                    method === 'GET'
                        ? 'No se pudo conectar con el servidor.'
                        : 'Se perdió la conexión. Verifica los datos antes de repetir la operación.'
                );
            }

            // Respuesta JSON incorrecta
            if (error instanceof SyntaxError) {

                throw new Error(
                    'El servidor devolvió una respuesta inválida.'
                );
            }

            throw error;

        } finally {

            clearTimeout(tiempoEspera);

            if (--pendientes === 0) {
                carga.textContent = '';
            }
        }
    }

    function boton(label, fn) {
        const b = el('button', label);
        b.type = 'button';
        b.onclick = async () => {
            if (b.disabled) return;
            b.disabled = true;
            try { await ejecutar(fn); }
            finally { b.disabled = false; }
        };
        return b;
    }

    function campo(label, max, value = '', tipo = 'input') {
        const c = el(tipo);
        c.placeholder = label;
        c.setAttribute('aria-label', label);
        c.maxLength = max;
        c.value = value ?? '';
        return c;
    }

    function lista(label, rows, value = '') {
        const s = el('select');
        s.setAttribute('aria-label', label);
        if (value === '') s.add(new Option(label, ''));
        for (const row of rows) s.add(new Option(row.name, row.id));
        s.value = value;
        return s;
    }

    function form(label, fn, ...controls) {
        const f = el('form');
        const submit = el('button', label);
        f.append(...controls, submit);
        f.onsubmit = event => {
            event.preventDefault();
            if (submit.disabled) return;
            submit.disabled = true;
            ejecutar(fn).finally(() => { submit.disabled = false; });
        };
        return f;
    }

    function fila(parent, titulo, ...items) {
        const a = el('article');
        a.append(el('div', titulo), ...items);
        parent.append(a);
    }

    function abrir(title) {
        const view = el('section');
        const heading = el('h2', title);
        heading.tabIndex = -1;
        panel.replaceChildren(heading, view);
        const section = /^(Crear ticket|Ticket #)/.test(title) ? 'Tickets' : title;
        for (const b of nav.children) b.setAttribute('aria-current', b.textContent === section ? 'page' : 'false');
        if (title !== 'Inicio') heading.focus();
        else window.scrollTo(0,0);
        return view;
    }

    function filtros(view, path, campos, render) {
        const results = el('div');
        if (path === 'tickets') {
            for (const [k,c] of Object.entries(campos)) {
                if (seleccion[k]) c.value = seleccion[k];
                if (c.selectedIndex === -1) c.selectedIndex = 0;
            }
        }
        let version = 0;
        async function cargar(page = 1) {
            const n = ++version;
            const q = new URLSearchParams({page});
            for (const [k,c] of Object.entries(campos)) if (c.value.trim()) q.set(k,c.value.trim());
            const data = await api(path + '?' + q);
            if (version !== n || !view.isConnected) return;
            if (path === 'tickets') seleccion = Object.fromEntries(q);
            results.replaceChildren();
            const { total, total_pages } = data.pagination;
            if (page > Math.max(1,total_pages)) return cargar(Math.max(1,total_pages));
            const cantidad = total === 1 ? '1 resultado' : total + ' resultados';
            const count = el('p',total ? cantidad + ' · Página ' + page + ' de ' + total_pages : 'Sin resultados. Prueba otros filtros.');
            count.setAttribute('role','status');
            results.append(count);
            for (const row of data[path]) render(results, row, () => cargar(page));
            if (page > 1) results.append(boton('Anterior', () => cargar(page-1)));
            if (page < total_pages) results.append(boton('Siguiente', () => cargar(page+1)));
        }
        const limpiar = boton('Limpiar filtros', () => {
            for (const c of Object.values(campos)) c.value = '';
            return cargar();
        });
        view.append(form('Buscar', () => cargar(), ...Object.values(campos), limpiar), results);
        return cargar(path === 'tickets' ? Number(seleccion.page || 1) : 1);
    }

    async function usuarios() {
        const view = abrir('Usuarios');
        const {roles} = await api('users/roles');
        return filtros(view, 'users', {
            search:campo('Nombre o correo',150), role_id:lista('Todos los roles',roles),
            is_active:lista('Todos los estados',[{id:1,name:'Activo'},{id:0,name:'Inactivo'}])
        }, (parent,u,refresh) => {
            const role = lista('Rol',roles,u.role_id);
            async function editar(action,body,label) {
                if (!confirm(label + ' · ' + u.email + '?')) return;
                const r = await api('users/'+u.id+'/'+action,'PATCH',body);
                if (r.changed && u.id === user.id) return cerrarSesion();
                await refresh();
                aviso.textContent = r.message;
            }
            const label = u.is_active ? 'Desactivar' : 'Activar';
            fila(parent, u.full_name+' · '+u.email+' · '+(u.is_active?'Activo':'Inactivo'), role,
                boton('Cambiar rol', () => editar('role',{role_id:Number(role.value)},'Cambiar a '+role.selectedOptions[0].text)),
                boton(label, () => editar('status',{is_active:u.is_active?0:1},label)));
        });
    }
    async function categorias() {
        const view = abrir('Categorías');
        function editor(c = {}) {
            const name = campo('Nombre',80,c.name);
            name.required = true;
            const description = campo('Descripción opcional',200,c.description);
            const f = form(c.id?'Guardar':'Crear categoría', async () => {
                await api(c.id?'categories/'+c.id:'categories',c.id?'PATCH':'POST',
                    {name:name.value,description:description.value});
                if (view.isConnected) await categorias();
            },name,description);
            if (c.id) {
                const label = c.is_active?'Desactivar':'Activar';
                f.append(boton(label, async () => {
                    if (!confirm(label+' '+c.name+'?')) return;
                    await api('categories/'+c.id+'/status','PATCH',{is_active:c.is_active?0:1});
                    if (view.isConnected) await categorias();
                }));
            }
            return f;
        }
        const {categories} = await api('categories');
        view.append(editor());
        for (const c of categories) fila(view,c.name+' · '+(c.is_active?'Activa':'Inactiva'),editor(c));
    }
    async function inicio() {
        const view = abrir('Inicio');
        const heading = view.previousElementSibling;
        heading.textContent = 'Resumen de tickets';
        const subtitulo = admin ? 'Todos los tickets del equipo' :
            user.role === 'Tecnico' ? 'Tus tickets y los asignados a ti' : 'Tus tickets';
        view.append(el('p', subtitulo));
        const grid = el('div');
        grid.className = 'indicadores';
        function tarjeta(label, valor, filtro, tono) {
            const b = boton('', () => {
                seleccion = filtro;
                return tickets();
            });
            b.className = 'indicador';
            b.dataset.tono = tono;
            b.append(el('span', label), el('strong', String(valor)), el('small','Ver tickets →'));
            grid.append(b);
        }
        try {
            const {total,statuses,critical} = await api('dashboard/summary');
            if (!view.isConnected) return;
            tarjeta('Total',total,{},'Total');
            for (const s of statuses) tarjeta(s.name,s.count,{status_id:s.id},s.name);
            tarjeta('Prioridad crítica',critical.count,{priority_id:critical.id},'Crítica');
            view.append(grid);
            if (!total) view.append(el('p','Aún no hay tickets disponibles.'));
        } catch {
            view.append(el('p','No se pudo cargar el resumen.'),boton('Reintentar',inicio));
        }
        view.append(boton('Crear ticket',nuevo));
    }

    function etiqueta(label) {
        const node = el('strong',label);
        node.className = 'etiqueta';
        node.dataset.tono = label;
        return node;
    }

    async function tickets() {
        const view = abrir('Tickets');
        const {categories,priorities,statuses} = await api('tickets/catalogs');
        const scopes = [{id:'mine',name:'Mis tickets'}];
        if (user.role !== 'Usuario') scopes.push({id:'assigned',name:'Asignados a mí'});
        view.append(boton('Crear ticket',nuevo));
        return filtros(view,'tickets',{
            search:campo('Número, título o descripción',150),
            view:lista('Todos los accesibles',scopes),
            category_id:lista('Categorías activas',categories),
            priority_id:lista('Todas las prioridades',priorities),
            status_id:lista('Todos los estados',statuses)
        }, (parent,t) => fila(parent,'#'+t.id+' · '+t.title+' · '+t.category,
            etiqueta(t.status),etiqueta(t.priority),...(t.pending?[etiqueta('Reapertura pendiente')]:[]),
            boton('Ver detalle',() => detalle(t.id))));
    }

    async function nuevo() {
        const view = abrir('Crear ticket');
        view.append(boton('Volver al listado',tickets));
        const {categories} = await api('tickets/catalogs');
        if (!categories.length) {
            view.append(el('p','No hay categorías activas. Contacta al administrador.'));
            return;
        }
        const title = campo('Título',150);
        const description = campo('Descripción',16000,'','textarea');
        const category = lista('Selecciona una categoría',categories);
        title.required = description.required = category.required = true;
        view.append(form('Registrar ticket',async () => {
            const {id} = await api('tickets','POST',
                {title:title.value,description:description.value,category_id:Number(category.value)});
            if (view.isConnected) await detalle(id);
        },title,category,description));
    }

    function texto(value) {
        const p = el('p',value);
        p.className = 'texto-crm';
        return p;
    }

        // CONSULTAR Y MOSTRAR HISTORIAL DEL TICKET
    async function mostrarHistorial(view, path) {

        const seccion = el('section');

        const titulo = el('h3', 'Historial del ticket');

        const contenido = el('div');

        const estado = el('p', 'Cargando historial...');

        estado.setAttribute('role', 'status');

        seccion.append(titulo, estado, contenido);
        view.append(seccion);

        try {

            // Consultar historial del ticket
            const {history} = await api(path + '/history');

            // Evitar actualizar una vista que ya no está abierta
            if (!view.isConnected) return;

            // Validar respuesta del servidor
            if (!Array.isArray(history)) {
                throw new Error('Respuesta de historial inválida');
            }

            // Comprobar si existen movimientos
            if (history.length === 0) {
                estado.textContent =
                    'Este ticket todavía no tiene movimientos.';
                return;
            }

            // Mostrar movimientos en orden cronológico
            for (const movimiento of history) {

                const fecha = movimiento.created_at
                    ? new Date(movimiento.created_at)
                        .toLocaleString('es-MX')
                    : 'Fecha no disponible';

                const responsable =
                    movimiento.changed_by_name || 'Usuario no disponible';

                const descripcion =
                    movimiento.description || 'Movimiento registrado';

                const elementos = [
                    texto(descripcion)
                ];

                // Mostrar cambios efectivos de estado
                if (
                    movimiento.old_status &&
                    movimiento.new_status &&
                    movimiento.old_status !== movimiento.new_status
                ) {

                    elementos.push(
                        el(
                            'strong',
                            movimiento.old_status +
                            ' → ' +
                            movimiento.new_status
                        )
                    );

                } else if (
                    !movimiento.old_status &&
                    movimiento.new_status
                ) {

                    // Estado inicial del ticket
                    elementos.push(
                        el(
                            'strong',
                            'Estado inicial: ' + movimiento.new_status
                        )
                    );
                }

                // Crear tarjeta del movimiento
                fila(
                    contenido,
                    responsable + ' · ' + fecha,
                    ...elementos
                );
            }

            // Retirar mensaje de carga
            estado.remove();

        } catch (error) {

            if (!view.isConnected) return;

            contenido.replaceChildren();

            estado.textContent =
                'No fue posible cargar el historial del ticket.';

            contenido.append(
                boton('Reintentar', async () => {
                    seccion.remove();
                    await mostrarHistorial(view, path);
                })
            );
        }
    }

    async function detalle(id) {
        const path = 'tickets/'+id;
        const view = abrir('Ticket #'+id);
        const {ticket:t} = await api(path);
        view.append(boton('Volver al listado', tickets),el('h3',t.title),texto(t.description));
        fila(view,t.category+' · '+t.status+' · Prioridad '+t.priority,
            el('span','Responsable · '+(t.responsible || 'Sin asignar')));
        async function modificar(action,body) {
            if (action === 'reopen' && body.action !== 'request' &&
                !confirm(body.action === 'approve' ? '¿Aprobar la reapertura?' : '¿Rechazar la solicitud?')) return;
            await api(path+'/'+action,'PATCH',body);
            if (view.isConnected) await detalle(id);
        }
        const actions = el('div');
        actions.className = 'acciones';
        view.append(actions);
        if (t.pending) actions.append(el('strong','Reapertura pendiente'));
        if (t.can_request) actions.append(boton('Solicitar reapertura',() => modificar('reopen',{action:'request'})));
        if (t.can_decide) {
            actions.append(boton('Aprobar reapertura',() => modificar('reopen',{action:'approve'})),
                boton('Rechazar solicitud',() => modificar('reopen',{action:'reject'})));
        }
        if (t.next_status) actions.append(boton('Pasar a '+t.next_status,
            () => modificar('status',{status:t.next_status})));
        if (admin) {
            const {priorities} = await api('tickets/catalogs');
            const priority = lista('Prioridad',priorities,t.priority_id);
            actions.append(form('Cambiar prioridad',() =>
                modificar('priority',{priority_id:Number(priority.value)}),priority));
            if (t.can_assign) {
                const {technicians} = await api('tickets/technicians');
                const options = technicians.filter(x => x.id !== t.assigned_to)
                    .map(x => ({id:x.id,name:x.name+' #'+x.id}));
                if (options.length) {
                    const tech = lista('Técnico activo',options);
                    tech.required = true;
                    actions.append(form(t.assigned_to?'Reasignar':'Asignar',() =>
                        modificar('assignment',{assigned_to:Number(tech.value)}),tech));
                } else actions.append(el('span','Sin otros técnicos activos disponibles'));
            }
        }
        view.append(el('h3','Comentarios'));
        const {comments} = await api(path+'/comments');
        if (!comments.length) view.append(el('p','Todavía no hay comentarios.'));
        for (const c of comments) {
            fila(view,c.author+' · '+new Date(c.created_at).toLocaleString('es-MX'),texto(c.message));
        }
        const message = campo('Escribe un comentario',16000,'','textarea');
        message.required = true;
        view.append(form('Publicar comentario',async () => {
            await api(path+'/comments','POST',{message:message.value});
            if (view.isConnected) await detalle(id);
        },message));

        await mostrarHistorial(view, path);
    }

    nav.append(boton('Inicio',inicio),boton('Tickets',() => {
        seleccion = {};
        return tickets();
    }));
    if (admin) nav.append(boton('Usuarios', usuarios),boton('Categorías', categorias));
    ejecutar(inicio);
}
