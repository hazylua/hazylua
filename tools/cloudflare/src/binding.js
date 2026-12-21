export const bindingName = (repository) => `REPO_${repository.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
