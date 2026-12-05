// The gateway for hazylua.dev: `/` and anything no repository owns come from this Worker's static files (the profile
// page), and `/<repository>` or `/<repository>/...` goes, unchanged, to that repository's Worker. Repository Workers
// have no routes of their own, so this Worker and its workers.dev address answer the same paths.
import routes from "../../../routes.json";
import { bindingName } from "./binding.js";

export default {
  async fetch(request, env) {
    const repository = new URL(request.url).pathname.split("/")[1];
    if (Object.hasOwn(routes, repository)) return env[bindingName(repository)].fetch(request);
    return env.ASSETS.fetch(request);
  },
};
