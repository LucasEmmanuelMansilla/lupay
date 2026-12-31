import type { UIBlock } from '@lupay/contracts';
import { Money, type DomainError, type Result } from '@lupay/domain';
import type { JSONValue } from 'ai';
import type { Account, AuditEntry } from '../application/ports.ts';
import type { BlockPresenter } from './blocks.ts';

/** What was found: the block goes to the app and the rest, the minimum, to the model. */
export type Finding = { readonly block: UIBlock | null; readonly forModel: JSONValue };

export const failed = (code: string): Finding => ({ block: null, forModel: { error: code } });

export const describeIdentifier = ({ identifier }: Pick<Account, 'identifier'>) =>
  identifier && { kind: identifier.kind, masked: `•••• ${identifier.value.slice(-4)}` };

/** What changed, without the reason nor the complete number of an account. */
export const describeChange = ({
  previousValue,
  newValue: { alias, amountMinor, ...newValue },
}: Pick<AuditEntry, 'previousValue' | 'newValue'>) => {
  // Lifting a restriction leaves nothing new: what it was about is in the previous value.
  const scope = newValue['scope'] ?? previousValue?.['scope'];
  return {
    ...(alias !== undefined && { newAlias: alias }),
    ...(scope !== undefined && { scope }),
    ...(amountMinor !== undefined && { amount: Money.ofMinor(BigInt(amountMinor)).toDecimal() }),
  };
};

/** The reasons that say more with a card. The rest, the model can explain or solve by itself. */
function describeProblem(error: DomainError, present: BlockPresenter): Finding {
  switch (error.code) {
    case 'INSUFFICIENT_FUNDS':
      return {
        block: present.problem(error),
        forModel: { error: error.code, missing: error.missing.toDecimal() },
      };
    case 'TRANSFER_LIMIT_EXCEEDED':
      return {
        block: present.problem(error),
        forModel: { error: error.code, available: error.available.toDecimal() },
      };
    case 'CAPABILITY_BLOCKED':
      return { block: present.problem(error), forModel: { error: error.code } };
    default:
      return failed(error.code);
  }
}

/** Asks a use case and describes the answer, or why there is none. */
export const createFind =
  ({
    present,
    reportFailure,
  }: {
    readonly present: BlockPresenter;
    readonly reportFailure: (error: unknown) => void;
  }) =>
  async <T>(
    ask: () => Promise<Result<T, DomainError>>,
    describe: (value: T) => Finding,
  ): Promise<Finding> => {
    try {
      const result = await ask();
      return result.ok ? describe(result.value) : describeProblem(result.error, present);
    } catch (error) {
      // The text of an unexpected failure may carry data: the model only learns that it failed.
      reportFailure(error);
      return failed('INTERNAL_ERROR');
    }
  };
