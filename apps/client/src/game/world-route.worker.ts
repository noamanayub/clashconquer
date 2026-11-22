import { planWorldRoute, type RouteRequest, type RouteResponse } from "./world-route";

self.addEventListener("message", ({ data }: MessageEvent<RouteRequest>) => {
  const result: RouteResponse = { key: data.key, route: planWorldRoute(data.from, data.destination, data.constructionKey) };
  self.postMessage(result);
});
