import { BoosterConfig } from '@boostercloud/framework-types'
import { EventHandlerBinding, EventHandlerFunctionDefinition } from '../types/functionDefinition'
import { resolveCosmosAuth } from '../helper/cosmos-auth-config'

/**
 * This function will listen to CosmosDB changes
 */
export class EventHandlerFunction {
  public constructor(readonly config: BoosterConfig) {}

  public getFunctionDefinition(): EventHandlerFunctionDefinition {
    const auth = resolveCosmosAuth(this.config)
    const eventHandlerBinding: EventHandlerBinding = {
      type: 'cosmosDBTrigger',
      name: 'rawEvent',
      direction: 'in',
      leaseContainerName: 'leases',
      connection: auth.connection,
      databaseName: this.config.resourceNames.applicationStack,
      containerName: this.config.resourceNames.eventsStore,
      createLeaseContainerIfNotExists: auth.createLeaseContainerIfNotExists ? 'true' : 'false',
    }
    return {
      name: 'eventHandler',
      config: {
        bindings: [eventHandlerBinding],
        scriptFile: this.config.functionRelativePath,
        entryPoint: this.config.eventDispatcherHandler.split('.')[1],
      },
    }
  }
}
