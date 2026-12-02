import { initBotId } from 'botid/client/core'

// Vercel BotID (fase 8, registro autoservicio). El script añade el desafío a
// las peticiones listadas; checkBotId() las verifica en el servidor
// (src/app/(marketing)/registro/actions.ts). Las Server Actions hacen POST a la ruta de la
// página que las invoca, por eso se protege la página y no una /api.
initBotId({
  protect: [
    { path: '/registro', method: 'POST' },
    { path: '/registro/confirmar', method: 'POST' },
  ],
})
