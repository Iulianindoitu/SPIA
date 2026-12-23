const ERROR_TEXT: Record<string, string> = {
  'provider.unreachable': 'provider.unreachableHelp',
  'provider.timeout': 'provider.timeoutHelp',
  'provider.bad_response': 'provider.badResponseHelp',
  'provider.model_not_found': 'provider.modelNotFoundHelp',
  'chat.busy': 'errors.busy',
  'input.invalid': 'errors.invalidInput',
  'attachment.not_found': 'attach.error.not_found',
  'output.blocked': 'chat.outputBlocked',
  'retry.not_allowed': 'chat.retryNotAllowed',
  'override.expired': 'override.error.expired',
  'override.used': 'override.error.used',
  'override.not_latest': 'override.error.notLatest',
  'override.not_blocked': 'override.error.notBlocked',
  'override.not_allowed': 'override.error.notAllowed',
  'override.content_changed': 'override.error.contentChanged',
  'override.confirm_required': 'override.error.confirmRequired',
}

/** Translation key for an error the service reports by name. */
export function errorText(key: string | null): string {
  return (key && ERROR_TEXT[key]) || 'errors.generic'
}
