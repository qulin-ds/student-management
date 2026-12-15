import { getRouterParam, proxyRequest } from 'h3'

export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event)
  const path = getRouterParam(event, 'path') ?? ''
  const target = new URL(`/api/rag/${path}`, config.nodeApiBase)
  return proxyRequest(event, target.toString(), {
    headers: { origin: new URL(config.nodeApiBase).origin },
  })
})
