// fetch() wrapper: adds the CSRF token, parses JSON, turns errors into ApiError.

class ApiError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;          // 0 means the server could not be reached
    this.fields = fields || {};    // per-field validation messages (422)
  }
}

const Api = {
  csrfToken: (document.querySelector('meta[name="csrf-token"]') || {}).content || "",

  async request(method, url, body) {
    const options = {
      method: method,
      credentials: "same-origin",
      headers: { Accept: "application/json" }
    };
    if (method !== "GET") options.headers["X-CSRF-Token"] = this.csrfToken;
    if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }

    // Time out after 10 seconds.
    const controller = new AbortController();
    const timer = setTimeout(function () { controller.abort(); }, 10000);
    options.signal = controller.signal;

    let response;
    try {
      response = await fetch(url, options);
    } catch (error) {
      throw new ApiError(0, error.name === "AbortError"
        ? "The server took too long to answer. Try again."
        : "Could not reach the server. Check your connection and try again.");
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null; // not JSON, e.g. a PHP fatal error page
    }

    if (!response.ok) {
      const message = data && data.error ? data.error : "The server returned an error (" + response.status + ").";
      throw new ApiError(response.status, message, data && data.fields);
    }
    if (data && typeof data.csrfToken === "string") this.csrfToken = data.csrfToken;
    return data;
  },

  get(url) { return this.request("GET", url); },
  post(url, body) { return this.request("POST", url, body); },
  put(url, body) { return this.request("PUT", url, body); },
  delete(url) { return this.request("DELETE", url); }
};
