// Static build: accounts and saved trips need the PHP server, so this
// stands in for js/trips.js and points people to the full version.
const Trips = {
  setup: function () {},
  startCreate: function () {
    const toast = document.getElementById("toast");
    toast.textContent = "Saving trips needs the full version.";
    toast.classList.add("is-visible");
    setTimeout(function () { toast.classList.remove("is-visible"); }, 3200);
    document.getElementById("trips").scrollIntoView({ behavior: "smooth", block: "start" });
  }
};
