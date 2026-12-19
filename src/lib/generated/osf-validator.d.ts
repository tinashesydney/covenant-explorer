export interface GeneratedSchemaError {
  instancePath?: string;
  keyword?: string;
  message?: string;
  params?: Record<string, unknown>;
}

export interface GeneratedValidate {
  (data: unknown): boolean;
  errors?: GeneratedSchemaError[] | null;
}

declare const validate: GeneratedValidate;
export default validate;
