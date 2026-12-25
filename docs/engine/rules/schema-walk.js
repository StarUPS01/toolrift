function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function resolveLocalRef(root, ref) {
    if (!ref.startsWith("#/"))
        return undefined;
    const segments = ref
        .slice(2)
        .split("/")
        .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
    let current = root;
    for (const seg of segments) {
        if (!isRecord(current) || !(seg in current))
            return undefined;
        current = current[seg];
    }
    return isRecord(current) ? current : undefined;
}
function isObjectSchema(schema) {
    return schema.type === "object" || isRecord(schema.properties);
}
/**
 * Recursively traverses a JSON Schema while tracking object nesting depth
 * and safely guarding against cyclic $ref definitions.
 */
export function walkSchema(rootSchema, hooks) {
    const activeRefs = new Set();
    const childDepth = (parentDepth, child) => isObjectSchema(child) ? parentDepth + 1 : parentDepth;
    const visit = (schema, ctx) => {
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
                    const typedProp = propSchema;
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
            const typedItems = schema.items;
            visit(typedItems, {
                path: `${ctx.path}.items`,
                objectDepth: childDepth(ctx.objectDepth, typedItems),
                isRoot: false,
            });
        }
        else if (Array.isArray(schema.items)) {
            schema.items.forEach((item, idx) => {
                if (isRecord(item)) {
                    const typedItem = item;
                    visit(typedItem, {
                        path: `${ctx.path}.items[${idx}]`,
                        objectDepth: childDepth(ctx.objectDepth, typedItem),
                        isRoot: false,
                    });
                }
            });
        }
        for (const key of ["anyOf", "oneOf", "allOf"]) {
            const variants = schema[key];
            if (Array.isArray(variants)) {
                variants.forEach((variant, idx) => {
                    if (isRecord(variant)) {
                        const typedVariant = variant;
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
//# sourceMappingURL=schema-walk.js.map