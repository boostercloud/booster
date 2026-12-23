import { expect } from 'chai'
import { App, TerraformStack, Testing } from 'cdktn'
import { AzurermProvider } from '@cdktn/provider-azurerm/lib/provider'
import { requireMinimumTerraformVersion } from '../../../src/infrastructure/helper/terraform-version'

describe('requireMinimumTerraformVersion', () => {
  it('requires Terraform 1.7 or later, which supports removed blocks, without dropping the providers', () => {
    const stack = new TerraformStack(new App(), 'version')
    new AzurermProvider(stack, 'provider', { features: [{}], subscriptionId: 'subscription' })
    requireMinimumTerraformVersion(stack)

    const terraform = JSON.parse(Testing.synth(stack) as unknown as string).terraform

    expect(terraform.required_version).to.equal('>= 1.7.0')
    expect(terraform.required_providers).to.have.property('azurerm')
  })
})
