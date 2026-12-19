import validate from "./generated/osf-validator.js";

export interface SchemaFailure {
  instancePath: string;
  keyword: string;
  message: string;
  params: Record<string, unknown>;
}

/** Lazy OSF v1 schema check. The standalone validator is imported on demand. */
export function validateOsfDocument(data: unknown): SchemaFailure[] {
  if (validate(data)) return [];
  return (validate.errors ?? []).map((error) => ({
    instancePath: error.instancePath || "",
    keyword: error.keyword ?? "",
    message: error.message ?? "invalid",
    params: (error.params ?? {}) as Record<string, unknown>,
  }));
}
