import { execFile } from 'child_process'
import { validateCosmosEndpoint } from './cosmos-endpoint'

export interface CosmosKeylessAcceptanceOptions {
  resourceGroupName: string
  accountName: string
  endpoint: string
}

export interface CosmosKeylessAcceptanceMetadata {
  disableLocalAuth: true
  documentEndpoint: string
}

/** Read-only ARM gate. Never changes authentication settings or reads account keys. */
export async function verifyCosmosKeylessAcceptance({
  resourceGroupName,
  accountName,
  endpoint,
}: CosmosKeylessAcceptanceOptions): Promise<CosmosKeylessAcceptanceMetadata> {
  if (typeof resourceGroupName !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,89}$/.test(resourceGroupName)) {
    throw new Error('Invalid resource group name for Cosmos keyless acceptance')
  }
  if (typeof accountName !== 'string' || !/^[a-z0-9][a-z0-9-]{1,42}[a-z0-9]$/.test(accountName)) {
    throw new Error('Invalid Cosmos account name for keyless acceptance')
  }
  const expectedEndpoint = validateCosmosEndpoint(endpoint)
  let metadata: unknown
  try {
    const output = await new Promise<string>((resolve, reject) => {
      execFile(
        'az',
        [
          'cosmosdb',
          'show',
          '--resource-group',
          resourceGroupName,
          '--name',
          accountName,
          '--query',
          '{disableLocalAuth:disableLocalAuth,documentEndpoint:documentEndpoint}',
          '--output',
          'json',
          '--only-show-errors',
        ],
        { cwd: '.', encoding: 'utf8' },
        (error, stdout) => (error ? reject(error) : resolve(stdout))
      )
    })
    metadata = JSON.parse(output)
  } catch {
    throw new Error('Unable to verify Cosmos ARM metadata. Check Azure CLI sign-in and account read permission.')
  }
  if (
    !metadata ||
    typeof metadata !== 'object' ||
    Array.isArray(metadata) ||
    !('disableLocalAuth' in metadata) ||
    metadata.disableLocalAuth !== true
  ) {
    throw new Error('Cosmos keyless acceptance requires ARM disableLocalAuth === true; no settings were changed.')
  }
  const documentEndpoint = validateCosmosEndpoint(
    'documentEndpoint' in metadata ? metadata.documentEndpoint : undefined
  )
  if (documentEndpoint !== expectedEndpoint) {
    throw new Error('Cosmos ARM documentEndpoint does not match BOOSTER_AZURE_COSMOS_ENDPOINT.')
  }
  return { disableLocalAuth: true, documentEndpoint }
}
