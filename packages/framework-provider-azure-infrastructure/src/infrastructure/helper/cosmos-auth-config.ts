import { CosmosAuthentication, BoosterConfig } from '@boostercloud/framework-types'
import { COSMOS_IDENTITY_CONNECTION, environmentVarNames } from '@boostercloud/framework-provider-azure'

export interface CosmosAuthPolicy {
  mode: 'connectionString' | 'managedIdentity'
  connection: string
  createLeaseContainerIfNotExists: boolean
  identity?: Extract<CosmosAuthentication, { type: 'managedIdentity' }>['identity']
}

export function resolveCosmosAuth(config: BoosterConfig): CosmosAuthPolicy {
  const authentication = config.azureConfiguration.cosmos.authentication ?? { type: 'connectionString' }
  if (authentication.type === 'connectionString') {
    if (config.env[environmentVarNames.cosmosDbEndpoint] !== undefined) {
      throw new Error(
        `${environmentVarNames.cosmosDbEndpoint} cannot be configured with connection-string Cosmos authentication`
      )
    }
    return {
      mode: 'connectionString',
      connection: environmentVarNames.cosmosDbConnectionString,
      createLeaseContainerIfNotExists: true,
    }
  }

  for (const setting of [
    environmentVarNames.cosmosDbEndpoint,
    environmentVarNames.cosmosDbCredentialType,
    environmentVarNames.cosmosDbManagedIdentityClientId,
    'COSMOSDB_IDENTITY__accountEndpoint',
    'COSMOSDB_IDENTITY__credential',
    'COSMOSDB_IDENTITY__clientId',
  ]) {
    if (config.env[setting] !== undefined) {
      throw new Error(`${setting} is reserved for managed-identity Cosmos deployment`)
    }
  }
  if (authentication.identity?.type === 'userAssigned') {
    if (!authentication.identity.name.trim() || !authentication.identity.resourceGroupName.trim()) {
      throw new Error('Cosmos user-assigned identity name and resource group name are required')
    }
  }
  return {
    mode: 'managedIdentity',
    connection: COSMOS_IDENTITY_CONNECTION,
    createLeaseContainerIfNotExists: false,
    identity: authentication.identity,
  }
}

export function cosmosLeaseContainerNames(config: BoosterConfig): string[] {
  const names = new Set<string>()
  const auth = resolveCosmosAuth(config)
  if (auth.mode !== 'managedIdentity') return []
  names.add('leases')
  if (config.enableSubscriptions) {
    for (const readModel of Object.keys(config.readModels)) names.add(`leases-${readModel}`)
  }
  return [...names]
}
