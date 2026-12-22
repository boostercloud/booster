import { TerraformStack } from 'cdktn'
import { MINIMUM_TERRAFORM_VERSION } from '../constants'

/** Makes an older Terraform CLI fail up front with a clear version error instead of on unknown syntax. */
export function requireMinimumTerraformVersion(stack: TerraformStack): void {
  stack.addOverride('terraform.required_version', `>= ${MINIMUM_TERRAFORM_VERSION}`)
}
