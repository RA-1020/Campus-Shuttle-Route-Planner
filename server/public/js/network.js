// The shuttle network, loaded from api/network.php.

let CONFIG = {};
let STOPS = [];
let ROUTES = [];
let SERVICE = {};

async function loadNetwork() {
  const data = await Api.get("api/network.php");
  if (!data || !Array.isArray(data.stops) || data.stops.length === 0 || !Array.isArray(data.routes)) {
    throw new ApiError(500, "The timetable came back empty. Run the seed script and reload.");
  }
  CONFIG = data.settings;
  STOPS = data.stops;
  ROUTES = data.routes;
  SERVICE = data.service;
  initPlanner();
}
