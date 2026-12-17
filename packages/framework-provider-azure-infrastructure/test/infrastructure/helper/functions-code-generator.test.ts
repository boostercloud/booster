import { expect } from 'chai'
import { BoosterConfig } from '@boostercloud/framework-types'
import { FunctionsCodeGenerator } from '../../../src/infrastructure/helper/functions-code-generator'

describe('FunctionsCodeGenerator Cosmos identity bindings', () => {
  for (const eventStreaming of [false, true]) {
    it(`configures every Cosmos registration with event streaming ${eventStreaming ? 'enabled' : 'disabled'}`, () => {
      const config = new BoosterConfig('test')
      config.azureConfiguration.cosmos.authentication = { type: 'managedIdentity' }
      config.eventStreamConfiguration.enabled = eventStreaming
      config.enableSubscriptions = true
      config.readModels.Order = {} as never
      const generator = new FunctionsCodeGenerator(config)
      const code = generator.generateFunctionsCode()
      const registrations = code.match(/app\.cosmosDB\([\s\S]*?\n\}\)/g) ?? []
      expect(registrations).to.have.length(2)
      for (const registration of registrations) {
        expect(registration).to.contain("connection: 'COSMOSDB_IDENTITY'")
        expect(registration).to.contain('createLeaseContainerIfNotExists: false')
        expect(registration).to.contain("leaseContainerName: 'leases'")
      }
      expect(code).to.contain(`app.cosmosDB('${eventStreaming ? 'eventProducer' : 'eventHandler'}'`)
      if (eventStreaming) {
        const consumer = generator.generateConsumerFunctionsCode()
        expect(consumer).to.contain("connection: 'EVENTHUB_CONNECTION_STRING'")
        expect(consumer).not.to.contain('app.cosmosDB')
      }
    })
  }

  it('uses the identity connection and disables lease creation for subscription notifiers', () => {
    const config = new BoosterConfig('test')
    config.azureConfiguration.cosmos.authentication = { type: 'managedIdentity' }
    config.readModels.Order = {} as never

    const code = new FunctionsCodeGenerator(config).generateFunctionsCode()

    expect(code).to.contain("app.cosmosDB('Order-subscriptions-notifier'")
    expect(code).to.contain("connection: 'COSMOSDB_IDENTITY'")
    expect(code).to.contain('createLeaseContainerIfNotExists: false')
    expect(code).to.contain("leaseContainerName: 'leases'")
  })
})
