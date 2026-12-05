// The service binding that reaches a repository's Worker, by repository name: "designs" -> "REPO_DESIGNS". Binding
// names must be identifiers, and repository names can hold "-" and ".".
export const bindingName = (repository) => `REPO_${repository.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
