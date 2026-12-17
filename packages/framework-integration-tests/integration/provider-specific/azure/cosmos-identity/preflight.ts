import { verifyCosmosKeylessAcceptance } from '@boostercloud/framework-provider-azure-infrastructure'
import { createResourceGroupName } from '@boostercloud/framework-provider-azure-infrastructure/dist/infrastructure/helper/utils'

export async function cosmosKeylessPreflight(env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (!env.BOOSTER_APP_SUFFIX || !/^[a-zA-Z0-9_-]+$/.test(env.BOOSTER_APP_SUFFIX)) {
    throw new Error('Set an explicit alphanumeric BOOSTER_APP_SUFFIX for the existing disposable Azure application.')
  }
  if (!env.REGION || !/^[a-zA-Z0-9]+(?: [a-zA-Z0-9]+)*$/.test(env.REGION)) {
    throw new Error('Set an explicit REGION for the existing disposable Azure application.')
  }
  if (!env.BOOSTER_AZURE_COSMOS_ENDPOINT) {
    throw new Error('Set BOOSTER_AZURE_COSMOS_ENDPOINT for the existing disposable Azure Cosmos account.')
  }
  const resourceGroupName = createResourceGroupName(`my-store-${env.BOOSTER_APP_SUFFIX}`, 'azure')
  await verifyCosmosKeylessAcceptance({
    resourceGroupName,
    accountName: `${resourceGroupName}cdba`,
    endpoint: env.BOOSTER_AZURE_COSMOS_ENDPOINT,
  })
  console.log(
    'Verified Cosmos ARM disableLocalAuth === true and matching endpoint. ' +
      'Existing-deployment E2E and functional tests write application test data; no deploy or nuke is performed.'
  )
}

if (require.main === module) {
  cosmosKeylessPreflight().catch((error: unknown) => {
    // Only the preflight's fixed diagnostics are printed; raw CLI output is discarded by the gate.
    console.error(error instanceof Error ? error.message : 'Cosmos keyless acceptance preflight failed.')
    process.exitCode = 1
  })
}
