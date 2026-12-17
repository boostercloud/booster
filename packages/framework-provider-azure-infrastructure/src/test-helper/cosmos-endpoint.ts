import { runCommand } from '@boostercloud/framework-common-helpers'

export function validateCosmosEndpoint(endpoint: unknown): string {
  try {
    if (typeof endpoint !== 'string' || endpoint.trim() !== endpoint) {
      throw new Error()
    }
    const url = new URL(endpoint)
    if (
      url.protocol !== 'https:' ||
      !url.hostname ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      url.port
    ) {
      throw new Error()
    }
    return url.href
  } catch {
    throw new Error('Invalid Cosmos endpoint: expected an HTTPS account endpoint without credentials, path, or query')
  }
}

export async function getCosmosEndpoint(resourceGroupName: string, explicitEndpoint?: string): Promise<string> {
  if (explicitEndpoint !== undefined) {
    return validateCosmosEndpoint(explicitEndpoint)
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(resourceGroupName)) {
    throw new Error('Invalid resource group name for Cosmos endpoint lookup')
  }
  let endpoint: unknown
  try {
    const output = await runCommand(
      '.',
      `az cosmosdb show --resource-group ${resourceGroupName} --name ${resourceGroupName}cdba --query documentEndpoint --output json`,
      true
    )
    endpoint = JSON.parse(output)
  } catch {
    throw new Error('Unable to discover Cosmos endpoint. Set an explicit Cosmos endpoint or check Azure CLI access.')
  }
  return validateCosmosEndpoint(endpoint)
}
