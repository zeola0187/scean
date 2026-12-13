
import { resolve } from 'node:path'
import { configureIllustration } from './index.mjs'
import { createOpenAIImages } from './openai.mjs'

export const name='scean-illustration-shared'
export function apply(ctx, config={}) {
  // Missing explicit admin configuration is an intentional off switch.
  if(config.enabled!==true)return
  if(typeof config.dataRoot!=='string'||config.dataRoot.trim()===''||typeof config.model!=='string')throw Error('ILLUSTRATION_HOST_CONFIG_REQUIRED')
  const isOffline=globalThis.__SCEAN_OFFLINE_TRANSPORT_GUARD===true
  if(!isOffline&&(config.externalAuthorized!==true||!(config.credentialRef==='OPEN_API_KEY'||/^scean\.illustration\.[a-z0-9._-]+$/.test(config.credentialRef??''))))throw Error('ILLUSTRATION_EXTERNAL_AUTH_REQUIRED')
  const transport=isOffline?async()=>{throw Error('ILLUSTRATION_NATIVE_SMOKE_NO_DISPATCH')}:null
  let credentials,service
  if(!isOffline)ctx.inject(['credentials'], scoped=>{
    credentials=scoped.get('credentials')
    service?.kick()
  })
  const provider=createOpenAIImages({model:config.model,maxRefs:config.maxRefs??3,
    fetchImpl:isOffline?transport:globalThis.fetch,allowExternal:!isOffline&&config.externalAuthorized===true,
    credential:async()=>{
      if(isOffline)return null
      const secret=await credentials?.resolve(config.credentialRef)
      if(typeof secret?.value!=='string'||!secret.value)throw Error('ILLUSTRATION_CREDENTIAL_NOT_AVAILABLE')
      return secret.value
    }})
  service=configureIllustration({root:resolve(config.dataRoot),provider,globalConcurrency:config.globalConcurrency??2,
    maxPerTurn:config.maxPerTurn??20,maxScopeConcurrency:config.maxScopeConcurrency??16,
    workConcurrency:config.workConcurrency??1,budgetMicros:config.budgetMicros??0})
  // Do not claim admitted restart work before the credential service exists.
  // Submitted rows still never replay.
  if(isOffline||credentials)service.kick()
  return service
}

