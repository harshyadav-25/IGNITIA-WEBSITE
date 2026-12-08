export function parseInput(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const error = new Error("Please check the highlighted fields and try again.");
    error.status = 400;
    error.details = result.error.flatten().fieldErrors;
    throw error;
  }
  return result.data;
}

export function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
