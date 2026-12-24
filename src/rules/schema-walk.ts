import type { JsonSchema } from "../types.ts";

export interface SchemaWalkContext {
  path: string;
  objectDepth: number;
  isRoot: boolean;
  propertyName?: string;
}

export interface SchemaWalkHooks {
  onNode: (schema: JsonSchema, ctx: SchemaWalkContext) => void;
  onUnresolvedRef?: (ref: string, ctx: SchemaWalkContext) => void;
  onCircularRef?: (ref: string, ctx: SchemaWalkContext) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveLocalRef(root: JsonSchema, ref: string): JsonSchema | undefined {
  if (!ref.startsWith("#/")) return undefined;
  const segments = ref
    .slice(2)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current: unknown = root;
  for (const seg of segments) {
    if (!isRecord(current) || !(seg in current)) return undefined;
    current = current[seg];
  }
  return isRecord(current) ? (current as JsonSchema) : undefined;
}

function isObjectSchema(schema: JsonSchema): boolean {
  return schema.type === "object" || isRecord(schema.properties);
}

/**
 * Recursively traverses a JSON Schema while tracking object nesting depth
 * and safely guarding against cyclic $ref definitions.
 */
export function walkSchema(rootSchema: JsonSchema, hooks: SchemaWalkHooks): void {
  const activeRefs = new Set<string>();

  const childDepth = (parentDepth: number, child: JsonSchema): number =>
    isObjectSchema(child) ? parentDepth + 1 : parentDepth;

  const visit = (schema: JsonSchema, ctx: SchemaWalkContext): void => {
    hooks.onNode(schema, ctx);

    if (typeof schema.$ref === "string") {
      const ref = schema.$ref;
      if (activeRefs.has(ref)) {
        hooks.onCircularRef?.(ref, ctx);
        return;
      }
      const target = resolveLocalRef(rootSchema, ref);
      if (!target) {
        hooks.onUnresolvedRef?.(ref, ctx);
        return;
      }
      activeRefs.add(ref);
      visit(target, {
        ...ctx,
        objectDepth: childDepth(ctx.objectDepth, target),
        isRoot: false,
      });
      activeRefs.delete(ref);
      return;
    }

    if (isRecord(schema.properties)) {
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        if (isRecord(propSchema)) {
          const typedProp = propSchema as JsonSchema;
          visit(typedProp, {
            path: `${ctx.path}.properties.${propName}`,
            objectDepth: childDepth(ctx.objectDepth, typedProp),
            isRoot: false,
            propertyName: propName,
          });
        }
      }
    }

    if (isRecord(schema.items)) {
      const typedItems = schema.items as JsonSchema;
      visit(typedItems, {
        path: `${ctx.path}.items`,
        objectDepth: childDepth(ctx.objectDepth, typedItems),
        isRoot: false,
      });
    } else if (Array.isArray(schema.items)) {
      schema.items.forEach((item, idx) => {
        if (isRecord(item)) {
          const typedItem = item as JsonSchema;
          visit(typedItem, {
            path: `${ctx.path}.items[${idx}]`,
            objectDepth: childDepth(ctx.objectDepth, typedItem),
            isRoot: false,
          });
        }
      });
    }

    for (const key of ["anyOf", "oneOf", "allOf"] as const) {
      const variants = schema[key];
      if (Array.isArray(variants)) {
        variants.forEach((variant, idx) => {
          if (isRecord(variant)) {
            const typedVariant = variant as JsonSchema;
            visit(typedVariant, {
              path: `${ctx.path}.${key}[${idx}]`,
              objectDepth: childDepth(ctx.objectDepth, typedVariant),
              isRoot: false,
            });
          }
        });
      }
    }
  };

  const initialDepth = isObjectSchema(rootSchema) ? 1 : 0;
  visit(rootSchema, { path: "$", objectDepth: initialDepth, isRoot: true });
}
