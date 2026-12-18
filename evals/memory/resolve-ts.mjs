import { registerHooks } from "node:module";

// Node 26 executes TypeScript but does not resolve extensionless Vite imports.
registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== "ERR_MODULE_NOT_FOUND" || !specifier.startsWith(".")
        || !context.parentURL?.endsWith(".ts") || /\.[^/]+$/.test(specifier.split("/").at(-1))) throw error;
      return nextResolve(specifier + ".ts", context);
    }
  },
});
