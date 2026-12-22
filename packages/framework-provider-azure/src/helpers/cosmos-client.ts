import { CosmosClient, CosmosClientOptions } from '@azure/cosmos'
import { DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity'
import { environmentVarNames } from '../constants'

export type CosmosEnvironment = Record<string, string | undefined>

let keyAuthenticationWarningEmitted = false

/** @internal Lets tests observe the once-per-process key-authentication deprecation warning again. */
export function resetKeyAuthenticationWarning(): void {
  keyAuthenticationWarningEmitted = false
}

function retryOptions(environment: CosmosEnvironment): CosmosClientOptions['connectionPolicy'] {
  const maxRetries = environment[environmentVarNames.cosmosDbMaxRetries]
  const retryInterval = environment[environmentVarNames.cosmosDbRetryInterval]
  const maxWaitTime = environment[environmentVarNames.cosmosDbMaxWaitTime]
  if (!maxRetries && !retryInterval && !maxWaitTime) return undefined
  return {
    retryOptions: {
      ...(maxRetries && { maxRetryAttemptCount: Number(maxRetries) }),
      ...(retryInterval && { fixedRetryIntervalInMilliseconds: Number(retryInterval) }),
      ...(maxWaitTime && { maxWaitTimeInSeconds: Number(maxWaitTime) }),
    },
  }
}

function endpoint(value: string): string {
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('COSMOSDB_ENDPOINT must be an absolute HTTPS URL')
  }
  if (
    parsed.protocol !== 'https:' ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('COSMOSDB_ENDPOINT must be an absolute HTTPS URL without credentials, query, or fragment')
  }
  return value
}

export function createCosmosClient(environment: CosmosEnvironment = process.env): CosmosClient | undefined {
  const endpointSetting = environment[environmentVarNames.cosmosDbEndpoint]
  const connectionPolicy = retryOptions(environment)
  if (typeof endpointSetting !== 'undefined') {
    const accountEndpoint = endpoint(endpointSetting.trim())
    const credentialType = environment[environmentVarNames.cosmosDbCredentialType]
    if (credentialType !== undefined && credentialType !== 'defaultAzure' && credentialType !== 'managedIdentity') {
      throw new Error('COSMOSDB_CREDENTIAL_TYPE must be defaultAzure or managedIdentity')
    }
    const clientId = environment[environmentVarNames.cosmosDbManagedIdentityClientId]
    if (clientId !== undefined && !clientId.trim()) {
      throw new Error('COSMOSDB_MANAGED_IDENTITY_CLIENT_ID cannot be empty')
    }
    const aadCredentials =
      credentialType === 'managedIdentity'
        ? new ManagedIdentityCredential(clientId ? { clientId: clientId.trim() } : undefined)
        : new DefaultAzureCredential(clientId ? { managedIdentityClientId: clientId.trim() } : undefined)
    return new CosmosClient({
      endpoint: accountEndpoint,
      aadCredentials,
      ...(connectionPolicy && { connectionPolicy }),
    })
  }

  const connectionString = environment[environmentVarNames.cosmosDbConnectionString]
  if (typeof connectionString === 'undefined') return undefined
  const client = new CosmosClient({
    connectionString,
    ...(connectionPolicy && { connectionPolicy }),
  })
  if (!keyAuthenticationWarningEmitted) {
    keyAuthenticationWarningEmitted = true
    process.emitWarning(
      'Cosmos DB access-key authentication is deprecated. Configure Cosmos managed identity and COSMOSDB_ENDPOINT. ' +
        'Key authentication remains supported for migration and emulator use; no removal date is set.',
      { type: 'DeprecationWarning', code: 'BOOSTER_COSMOS_KEY_AUTH' }
    )
  }
  return client
}
