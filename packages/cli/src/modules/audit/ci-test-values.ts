import type { BuiltInModuleId } from "../../module-ids";
import type { CiTestValues } from "../ci-test-values";
import { resolveAudit } from "./answers";

export const AUDIT_MODULE_ID = "audit" as const satisfies BuiltInModuleId;

// audit.ts reads a 32-byte base64 key (@anbase/crypto createSecretCipher) and
// refuses to load without one. This one is public: tests only need it well formed.
const AUDIT_TEST_KEY = btoa("anbase-ci-test-key-not-a-secret!");

export const auditCiTestValues: CiTestValues = {
  moduleId: AUDIT_MODULE_ID,
  values: (answers) => ({
    [resolveAudit(answers).cursorKeyEnv]: AUDIT_TEST_KEY,
  }),
};
