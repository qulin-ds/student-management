import { createServer } from 'node:http'
import { port } from './config.js'
import { attachRealtime } from './realtime.js'
import { handleRequest } from './routes.js'

export const server = createServer(handleRequest)
attachRealtime(server)
server.listen(port, '0.0.0.0')
