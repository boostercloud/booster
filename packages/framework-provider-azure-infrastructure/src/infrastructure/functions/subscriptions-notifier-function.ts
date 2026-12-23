import { BoosterConfig } from '@boostercloud/framework-types'
import { resolveCosmosAuth } from '../helper/cosmos-auth-config'
import { SubscriptionsNotifierFunctionDefinition } from '../types/functionDefinition'

export class SubscriptionsNotifierFunction {
  public constructor(readonly config: BoosterConfig) {}

  public getFunctionDefinition(): Array<SubscriptionsNotifierFunctionDefinition> {
    const auth = resolveCosmosAuth(this.config)
    return Object.keys(this.config.readModels).map((readModel) => {
      return {
        name: `${readModel}-subscriptions-notifier`,
        config: {
          bindings: [
            {
              type: 'cosmosDBTrigger',
              name: 'rawEvent',
              direction: 'in',
              leaseContainerName: `leases-${readModel}`,
              connection: auth.connection,
              databaseName: this.config.resourceNames.applicationStack,
              containerName: this.config.resourceNames.forReadModel(readModel),
              createLeaseContainerIfNotExists: auth.createLeaseContainerIfNotExists ? 'true' : 'false',
            },
            {
              type: 'webPubSubConnection',
              name: 'connection',
              hub: 'booster',
              direction: 'out',
            },
          ],
          scriptFile: this.config.functionRelativePath,
          entryPoint: this.config.notifySubscribersHandler.split('.')[1],
        },
      }
    })
  }
}
