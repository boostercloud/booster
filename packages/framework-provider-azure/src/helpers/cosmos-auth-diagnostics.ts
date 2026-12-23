import { CosmosClient } from '@azure/cosmos'
import { CosmosEnvironment } from './cosmos-client'

export function isCosmosAuthenticationError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const status = 'code' in error ? error.code : undefined
  const statusCode = 'statusCode' in error ? error.statusCode : undefined
  return (
    status === 401 ||
    status === 403 ||
    statusCode === 401 ||
    statusCode === 403 ||
    ('name' in error &&
      [
        'AuthenticationError',
        'AuthenticationRequiredError',
        'CredentialUnavailableError',
        'AggregateAuthenticationError',
      ].includes(String(error.name)))
  )
}

export function bindCosmos<Args extends unknown[], Result>(
  operation: (client: CosmosClient, ...args: Args) => Promise<Result>,
  client: CosmosClient,
  environment: CosmosEnvironment = process.env
): (...args: Args) => Promise<Result> {
  return async (...args) => {
    try {
      return await operation(client, ...args)
    } catch (error) {
      const endpoint = environment.COSMOSDB_ENDPOINT
      if (endpoint && isCosmosAuthenticationError(error)) {
        const identity =
          environment.COSMOSDB_MANAGED_IDENTITY_CLIENT_ID?.trim() ||
          (environment.COSMOSDB_CREDENTIAL_TYPE === 'managedIdentity' ? 'system-assigned' : 'developer/default chain')
        console.error(
          '[Booster]|Cosmos authentication failed:',
          JSON.stringify({ identity, account: accountOrigin(endpoint) }),
          'Check identity attachment/token availability and Cosmos DB data-plane Data Contributor on the application ' +
            'database (including leases and metadata reads). Allow for RBAC propagation; a 403 can also indicate ' +
            'network restrictions. No account-key fallback was attempted.'
        )
      }
      throw error
    }
  }
}

// A malformed endpoint must not replace the original Cosmos error with a URL parsing error.
function accountOrigin(endpoint: string): string {
  try {
    return new URL(endpoint).origin
  } catch {
    return '<invalid COSMOSDB_ENDPOINT>'
  }
}
