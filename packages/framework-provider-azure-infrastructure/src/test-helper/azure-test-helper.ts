import { configuration } from '../infrastructure/helper/params'
import { getCosmosConnectionStrings, getResourceGroup } from '../infrastructure/helper/az-cli-helper'
import { ResourceGroup } from '../infrastructure/types/resource-group'
import { AzureCounters } from './azure-counters'
import { AzureQueries } from './azure-queries'
import { CosmosClient } from '@azure/cosmos'

interface ApplicationOutputs {
  graphqlURL: string
  websocketURL: string
  healthURL: string
}

export class AzureTestHelper {
  private constructor(
    readonly outputs: ApplicationOutputs,
    readonly counters: AzureCounters,
    readonly queries: AzureQueries
  ) {}

  public static async checkResourceGroup(applicationName: string, environmentName: string): Promise<ResourceGroup> {
    return getResourceGroup(applicationName, environmentName)
  }

  public static async build(appName: string, environmentName: string): Promise<AzureTestHelper> {
    const resourceGroup = await this.checkResourceGroup(appName, environmentName)
    this.ensureAzureConfiguration()
    // The test helpers read Cosmos with the account key, so they work against apps deployed in either
    // authentication mode as long as local (key) authentication stays enabled on the account.
    const cosmosClient = new CosmosClient(await this.getCosmosConnection(appName, environmentName))

    return new AzureTestHelper(
      {
        graphqlURL: await this.graphqlURL(resourceGroup),
        websocketURL: await this.websocketURL(resourceGroup, 'booster'),
        healthURL: await this.healthURL(resourceGroup),
      },
      new AzureCounters(appName, cosmosClient),
      new AzureQueries(appName, cosmosClient)
    )
  }

  public static ensureAzureConfiguration(): void {
    console.log('Checking Azure configuration...')
    if (!configuration.appId || !configuration.tenantId || !configuration.secret || !configuration.subscriptionId) {
      throw new Error(
        'Azure credentials were not properly loaded and are required to run the integration tests' +
          `\nappId = ${configuration.appId}` +
          `\ntenantId = ${configuration.tenantId}` +
          `\nsecret = ${configuration.secret}` +
          `\nsubscriptionId = ${configuration.subscriptionId}`
      )
    }
    if (!configuration.region) {
      throw new Error('Azure region was not properly loaded and is required to run the integration tests. ')
    } else {
      console.log('Azure Region set to ' + configuration.region)
    }
  }

  private static async getCosmosConnection(appName: string, environmentName: string): Promise<string> {
    const connectionDetails = await getCosmosConnectionStrings(appName, environmentName)
    const mainDbConnection = connectionDetails.connectionStrings[0]
    if (!mainDbConnection) {
      throw new Error('Unable to get cosmos connection details from current resource group')
    }
    return mainDbConnection.connectionString
  }

  public static async graphqlURL(resourceGroup: ResourceGroup): Promise<string> {
    const environment = process.env.BOOSTER_ENV ?? 'DEFAULT'
    const region = this.getRegion()
    const url = `http://${resourceGroup.name}apis.${region}.cloudapp.azure.com/${environment}/graphql`
    console.log(`service Url: ${url}`)
    return url
  }

  public static async healthURL(resourceGroup: ResourceGroup): Promise<string> {
    const environment = process.env.BOOSTER_ENV ?? 'azure'
    const region = this.getRegion()
    return `http://${resourceGroup.name}apis.${region}.cloudapp.azure.com/${environment}/sensor/health/`
  }

  private static async websocketURL(resourceGroup: ResourceGroup, hubName: string): Promise<string> {
    return `wss://${resourceGroup.name}wps.webpubsub.azure.com:443/client/hubs/${hubName}`
  }

  private static getRegion() {
    return (process.env['REGION'] ?? '').toLowerCase().replace(/ /g, '')
  }
}
