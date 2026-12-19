import Ajv2020 from "ajv/dist/2020.js";
import osfSchema from "../../data/schema/osf-v1.schema.json";

export interface SchemaFailure {
  instancePath: string;
  keyword: string;
  message: string;
  params: Record<string, unknown>;
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(osfSchema);

/** Lazy OSF v1 schema check. Imported on demand so Ajv stays out of the entry chunk. */
export function validateOsfDocument(data: unknown): SchemaFailure[] {
  if (validate(data)) return [];
  return (validate.errors ?? []).map((error) => ({
    instancePath: error.instancePath || "",
    keyword: error.keyword,
    message: error.message ?? "invalid",
    params: (error.params ?? {}) as Record<string, unknown>,
  }));
}
