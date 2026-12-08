import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, downloadCsv } from "./api.js";

const AuthContext = createContext(null);
const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

function useAuth() {
  return useContext(AuthContext);
}

function formatDate(value, options = {}) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    ...options,
  }).format(new Date(value));
}

function Alert({ children, kind = "error" }) {
  if (!children) return null;
  return <div className={`alert alert-${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}

function Loading({ label = "Loading…" }) {
  return <p className="loading" role="status">{label}</p>;
}

function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    api("/auth/me")
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch((error) => {
        if (error.status !== 401) setAuthError(error.message);
      })
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    authError,
    clearAuthError: () => setAuthError(""),
    signIn: async (credentials) => {
      const result = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
      });
      setUser(result.user);
      setAuthError("");
      return result.user;
    },
    signUp: async (details) => {
      const result = await api("/auth/signup", {
        method: "POST",
        body: JSON.stringify(details),
      });
      setUser(result.user);
      setAuthError("");
      return result.user;
    },
    signOut: async () => {
      await api("/auth/logout", { method: "POST" });
      setUser(null);
    },
  }), [user, loading, authError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

function AppShell() {
  const location = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <>
      <Header />
      <Alert kind="info">{useAuth().authError}</Alert>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:slug" element={<EventDetailPage />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="/tickets" element={<ProtectedRoute><TicketsPage /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute admin><AdminPage /></ProtectedRoute>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Footer />
    </>
  );
}

function Header() {
  const { user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  async function handleSignOut() {
    setError("");
    try {
      await signOut();
      setMenuOpen(false);
      navigate("/");
    } catch (signOutError) {
      setError(signOutError.message);
    }
  }

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header className="topbar">
      <nav className="nav wrap" aria-label="Main navigation">
        <Link className="brand" to="/" onClick={closeMenu} aria-label="Ignitia home">
          <span className="brand-mark" aria-hidden="true">✳</span> IGNITIA
        </Link>
        <button
          className="menu-toggle"
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="navigation-links"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span aria-hidden="true">{menuOpen ? "×" : "☰"}</span>
        </button>
        <div className={`nav-links${menuOpen ? " is-open" : ""}`} id="navigation-links">
          <Link to="/events" onClick={closeMenu}>Events</Link>
          <Link to="/#about" onClick={closeMenu}>About</Link>
          {user ? (
            <>
              <Link to="/tickets" onClick={closeMenu}>My tickets</Link>
              {user.role === "admin" && <Link to="/admin" onClick={closeMenu}>Admin</Link>}
              <button className="nav-link-button" type="button" onClick={handleSignOut}>Sign out</button>
            </>
          ) : (
            <>
              <Link to="/login" onClick={closeMenu}>Sign in</Link>
              <Link className="nav-cta" to="/signup" onClick={closeMenu}>
                Create account <span aria-hidden="true">↗</span>
              </Link>
            </>
          )}
        </div>
      </nav>
      <div className="wrap header-error"><Alert>{error}</Alert></div>
    </header>
  );
}

function ProtectedRoute({ children, admin = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <main className="page wrap"><Loading /></main>;
  if (!user) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (admin && user.role !== "admin") return <Navigate to="/" replace />;
  return children;
}

function HeroPoster() {
  return (
    <div className="poster" aria-label="Ignitia 2026 festival poster">
      <div className="poster-top"><span>PSIT<br />Kanpur</span><span>Ideas in motion<br />Since day one</span></div>
      <div className="poster-title">Igni<span>tia.</span></div>
      <span className="poster-year">2026</span>
      <div className="poster-bottom"><span>Make some noise</span><span>Campus festival</span></div>
    </div>
  );
}

function Home() {
  const [events, setEvents] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/events?pageSize=3")
      .then((result) => setEvents(result.events))
      .catch((requestError) => setError(requestError.message));
  }, []);

  return (
    <main>
      <section className="hero wrap" id="home">
        <div>
          <p className="eyebrow">PSIT, Kanpur · Campus festival</p>
          <h1>Make some <span>noise.</span></h1>
          <p className="hero-copy">
            A campus brought to life by big ideas, bold performances, and the people
            who make both happen. This is Ignitia.
          </p>
          <div className="hero-actions">
            <Link className="button" to="/events">Explore events <span aria-hidden="true">↘</span></Link>
            <a className="button button-light" href="#about">Get to know us</a>
          </div>
          <p className="hero-note">Ignitia 2026 · Browse events and reserve your place</p>
        </div>
        <HeroPoster />
      </section>

      <div className="ticker" aria-label="Ideas, culture, competition, community">
        <div className="ticker-inner">
          {["Ideas", "Culture", "Competition", "Community", "Ideas", "Culture", "Competition", "Community"].map((item, index) => (
            <span className="ticker-item" key={`${item}-${index}`}>
              {item}<span className="ticker-star" aria-hidden="true">✳</span>
            </span>
          ))}
        </div>
      </div>

      <section className="section wrap" id="events">
        <div className="section-heading">
          <div><p className="eyebrow">A little bit of everything</p><h2>Find your <span>kind of spark.</span></h2></div>
          <p className="section-intro">Make something, get on stage, or bring your A-game. Find the event that feels like yours.</p>
        </div>
        <Alert>{error}</Alert>
        {events.length ? (
          <EventGrid events={events} />
        ) : !error ? <Loading label="Loading the line-up…" /> : null}
        <div className="section-action"><Link className="text-link" to="/events">See all events <span aria-hidden="true">↗</span></Link></div>
      </section>

      <section className="about wrap" id="about">
        <div><p className="eyebrow">Not just another fest</p><h2>Made here.<br /><span>Felt everywhere.</span></h2></div>
        <div className="about-copy">
          <p>Ignitia is PSIT Kanpur showing up as its most curious, creative, and competitive self. One campus, a whole lot of different talents—and room for everyone to bring theirs.</p>
          <p>Explore the events, find your people, and make a memory worth taking home.</p>
        </div>
      </section>

      <section className="final-cta wrap">
        <div><p className="eyebrow">Your next story starts here</p><h2>Keep your <span>curiosity</span> close.</h2></div>
        <Link className="button" to="/events">Find your event <span aria-hidden="true">↗</span></Link>
      </section>
    </main>
  );
}

function EventGrid({ events }) {
  if (!events.length) return <div className="empty-state"><h3>No events yet</h3><p>Check back soon for the Ignitia line-up.</p></div>;
  return <div className="event-grid">{events.map((event) => <EventCard key={event.id} event={event} />)}</div>;
}

function EventCard({ event }) {
  return (
    <article className="event-card">
      <div className="event-meta"><span>{event.category}</span><span>{event.seatsLeft} seats left</span></div>
      <div className="event-graphic" aria-hidden="true">{event.category.slice(0, 3).toUpperCase()}</div>
      <h3>{event.title}</h3>
      <p>{event.description}</p>
      <div className="event-card-footer">
        <span className="event-price">{event.feePaise ? currency.format(event.feeRupees) : "Free"}</span>
        <Link className="text-link" to={`/events/${event.slug}`}>Event details <span aria-hidden="true">↗</span></Link>
      </div>
    </article>
  );
}

function EventsPage() {
  const [events, setEvents] = useState([]);
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ page: String(page), pageSize: "24" });
      if (category !== "all") query.set("category", category);
      if (search.trim()) query.set("q", search.trim());
      setLoading(true);
      api(`/events?${query}`)
        .then((result) => {
          if (active) {
            setEvents((current) => page === 1 ? result.events : [...current, ...result.events]);
            setHasMore(result.hasMore);
            setError("");
          }
        })
        .catch((requestError) => {
          if (active) setError(requestError.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 140);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [category, search, page]);

  return (
    <main className="page wrap">
      <div className="page-heading">
        <p className="eyebrow">The line-up</p>
        <h1>Find your <span>event.</span></h1>
        <p className="section-intro">Pick your lane—or try something completely new.</p>
      </div>
      <div className="event-tools">
        <label className="search-field">
          <span className="sr-only">Search events</span>
          <input
            value={search}
            onChange={(event) => {
              setPage(1);
              setSearch(event.target.value);
            }}
            placeholder="Search events…"
          />
        </label>
        <div className="filters" role="group" aria-label="Filter events by category">
          {["all", "Tech", "Culture", "Arena", "Other"].map((value) => (
            <button
              className="filter-button"
              type="button"
              key={value}
              aria-pressed={category === value.toLowerCase()}
              onClick={() => {
                setPage(1);
                setCategory(value.toLowerCase());
              }}
            >
              {value === "all" ? "Everything" : value}
            </button>
          ))}
        </div>
      </div>
      <Alert>{error}</Alert>
      {loading ? <Loading label="Finding events…" /> : <EventGrid events={events} />}
      {!loading && hasMore && (
        <div className="section-action">
          <button className="button button-light" type="button" onClick={() => setPage((current) => current + 1)}>
            Load more events <span aria-hidden="true">↓</span>
          </button>
        </div>
      )}
    </main>
  );
}

function EventDetailPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api(`/events/${encodeURIComponent(slug)}`)
      .then((result) => {
        if (active) setEvent(result.event);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [slug]);

  async function register() {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/events/${slug}`)}`);
      return;
    }
    if (!event || busy) return;
    setBusy(true);
    setError("");
    try {
      if (event.feePaise === 0) {
        await api("/registrations", {
          method: "POST",
          body: JSON.stringify({ eventId: event.id }),
        });
        navigate("/tickets?registered=1");
        return;
      }

      const order = await api("/payments/order", {
        method: "POST",
        body: JSON.stringify({ eventId: event.id }),
      });
      await loadRazorpay();
      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: "Ignitia 2026",
        description: event.title,
        order_id: order.orderId,
        prefill: { name: user.name, email: user.email },
        theme: { color: "#e87932" },
        handler: async (result) => {
          try {
            await api("/payments/verify", {
              method: "POST",
              body: JSON.stringify({
                orderId: result.razorpay_order_id,
                paymentId: result.razorpay_payment_id,
                signature: result.razorpay_signature,
              }),
            });
            navigate("/tickets?registered=1");
          } catch (verifyError) {
            setError(verifyError.message);
            setBusy(false);
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      checkout.on("payment.failed", (result) => {
        setError(result.error?.description || "Payment did not complete. You can try again.");
        setBusy(false);
      });
      checkout.open();
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  if (loading) return <main className="page wrap"><Loading /></main>;
  if (error && !event) return <main className="page wrap"><Alert>{error}</Alert><Link className="text-link" to="/events">Back to events</Link></main>;
  if (!event) return null;

  return (
    <main className="page wrap">
      <Link className="back-link" to="/events">← All events</Link>
      <section className="detail-layout">
        <div className="detail-main">
          <p className="eyebrow">{event.category} · Ignitia 2026</p>
          <h1>{event.title}</h1>
          <p className="detail-description">{event.description}</p>
          <dl className="event-facts">
            <div><dt>When</dt><dd>{formatDate(event.startsAt)}</dd></div>
            <div><dt>Where</dt><dd>{event.venue}</dd></div>
            <div><dt>Entry</dt><dd>{event.feePaise ? currency.format(event.feeRupees) : "Free"}</dd></div>
            <div><dt>Availability</dt><dd>{event.seatsLeft} of {event.capacity} seats left</dd></div>
          </dl>
        </div>
        <aside className="registration-panel">
          <p className="eyebrow">Save your spot</p>
          <div className="detail-price">{event.feePaise ? currency.format(event.feeRupees) : "Free"}</div>
          <p>{user ? `Signed in as ${user.email}` : "Sign in or create an account to register."}</p>
          <Alert>{error}</Alert>
          <button className="button button-wide" type="button" disabled={busy || event.seatsLeft <= 0} onClick={register}>
            {event.seatsLeft <= 0 ? "Event full" : busy ? "Preparing…" : event.feePaise ? "Pay & register" : "Register for free"}
          </button>
          <small>{event.feePaise ? "Secure test-mode checkout via Razorpay." : "A ticket will be created after registration."}</small>
        </aside>
      </section>
    </main>
  );
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]');
    if (existing) {
      existing.addEventListener("load", resolve, { once: true });
      existing.addEventListener("error", () => reject(new Error("Could not load the payment checkout.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.dataset.razorpayCheckout = "true";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load the payment checkout."));
    document.body.append(script);
  });
}

function AuthPage({ mode }) {
  const isSignup = mode === "signup";
  const { user, loading, signIn, signUp } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const redirect = params.get("redirect");
  const destination = redirect?.startsWith("/") &&
    !redirect.startsWith("//") &&
    !redirect.includes("\\") &&
    !/[\u0000-\u001f]/.test(redirect)
    ? redirect
    : "/tickets";

  if (loading) return <main className="page wrap"><Loading /></main>;
  if (user) return <Navigate to={destination} replace />;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const credentials = isSignup
        ? { name, email, password }
        : { email, password };
      if (isSignup) await signUp(credentials);
      else await signIn(credentials);
      navigate(destination, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page wrap">
      <section className="auth-card">
        <p className="eyebrow">{isSignup ? "Join the crowd" : "Good to see you"}</p>
        <h1>{isSignup ? "Make it official." : "Welcome back."}</h1>
        <p className="auth-intro">{isSignup ? "Create your account to register and keep your tickets together." : "Sign in to pick up where you left off."}</p>
        <Alert>{error}</Alert>
        <form className="form" onSubmit={submit}>
          {isSignup && (
            <label>
              Your name
              <input autoComplete="name" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
          )}
          <label>
            Email address
            <input type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>
            Password
            <input type="password" autoComplete={isSignup ? "new-password" : "current-password"} required minLength={isSignup ? 8 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} />
            {isSignup && <small>Use at least 8 characters.</small>}
          </label>
          <button className="button button-wide" type="submit" disabled={busy}>
            {busy ? "One moment…" : isSignup ? "Create account" : "Sign in"}
          </button>
        </form>
        <p className="auth-switch">
          {isSignup ? "Already have an account?" : "New to Ignitia?"}{" "}
          <Link to={`${isSignup ? "/login" : "/signup"}${redirect ? `?redirect=${encodeURIComponent(redirect)}` : ""}`}>
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </section>
    </main>
  );
}

function TicketsPage() {
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchParams] = useSearchParams();

  useEffect(() => {
    api("/registrations/mine")
      .then((result) => setTickets(result.registrations))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="page wrap">
      <div className="page-heading">
        <p className="eyebrow">Your Ignitia plans</p>
        <h1>My <span>tickets.</span></h1>
        <p className="section-intro">Your confirmed registrations, all in one place.</p>
      </div>
      {searchParams.has("registered") && <Alert kind="success">You're registered. Your ticket is ready.</Alert>}
      <Alert>{error}</Alert>
      {loading ? <Loading label="Finding your tickets…" /> : tickets.length ? (
        <div className="ticket-list">
          {tickets.map((ticket) => (
            <article className="ticket" key={ticket.id}>
              <div className="ticket-info">
                <span className={`status status-${ticket.status}`}>{ticket.status}</span>
                <h2><Link to={`/events/${ticket.event.slug}`}>{ticket.event.title}</Link></h2>
                <p>{formatDate(ticket.event.startsAt)} · {ticket.event.venue}</p>
              </div>
              <div className="ticket-code">
                <span>Ticket code</span>
                <strong>{ticket.ticketCode || "Pending payment"}</strong>
              </div>
            </article>
          ))}
        </div>
      ) : !error ? (
        <div className="empty-state"><h2>No tickets yet.</h2><p>Find an event and save yourself a spot.</p><Link className="button" to="/events">Browse events</Link></div>
      ) : null}
    </main>
  );
}

const emptyEventForm = {
  title: "",
  category: "Tech",
  description: "",
  venue: "PSIT Campus",
  startsAt: "",
  capacity: "100",
  feeRupees: "0",
};

function localDateTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function AdminPage() {
  const [events, setEvents] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [registrations, setRegistrations] = useState([]);
  const [form, setForm] = useState(emptyEventForm);
  const [editingId, setEditingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function refreshEvents() {
    const result = await api("/admin/events");
    setEvents(result.events);
    if (!selectedId && result.events[0]) setSelectedId(String(result.events[0].id));
    return result.events;
  }

  useEffect(() => {
    refreshEvents()
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setRegistrations([]);
      return;
    }
    api(`/admin/events/${selectedId}/registrations`)
      .then((result) => setRegistrations(result.registrations))
      .catch((requestError) => setError(requestError.message));
  }, [selectedId]);

  function startEdit(event) {
    setEditingId(String(event.id));
    setForm({
      title: event.title,
      category: event.category,
      description: event.description,
      venue: event.venue,
      startsAt: localDateTime(event.startsAt),
      capacity: String(event.capacity),
      feeRupees: String(event.feeRupees),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function resetForm() {
    setEditingId("");
    setForm(emptyEventForm);
  }

  async function saveEvent(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = {
        ...form,
        startsAt: new Date(form.startsAt).toISOString(),
        capacity: Number(form.capacity),
        feeRupees: Number(form.feeRupees),
      };
      if (editingId) {
        await api(`/admin/events/${editingId}`, { method: "PUT", body: JSON.stringify(body) });
        setNotice("Event updated.");
      } else {
        await api("/admin/events", { method: "POST", body: JSON.stringify(body) });
        setNotice("Event created.");
      }
      resetForm();
      await refreshEvents();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    if (!selectedId) return;
    setError("");
    try {
      await downloadCsv(`/admin/events/${selectedId}/registrations.csv`, `ignitia-event-${selectedId}-registrations.csv`);
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  if (loading) return <main className="page wrap"><Loading label="Loading admin tools…" /></main>;

  return (
    <main className="page wrap admin-page">
      <div className="page-heading">
        <p className="eyebrow">The control room</p>
        <h1>Admin <span>desk.</span></h1>
        <p className="section-intro">Create events and keep an eye on who's coming.</p>
      </div>
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>
      <div className="admin-grid">
        <section className="admin-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">{editingId ? "Edit event" : "New listing"}</p><h2>{editingId ? "Update the details." : "Add an event."}</h2></div>
            {editingId && <button className="text-button" type="button" onClick={resetForm}>Cancel edit</button>}
          </div>
          <form className="form" onSubmit={saveEvent}>
            <label>Event title<input required minLength={3} maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
            <div className="form-row">
              <label>Category
                <select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                  {["Tech", "Culture", "Arena", "Other"].map((category) => <option key={category}>{category}</option>)}
                </select>
              </label>
              <label>Venue<input required maxLength={180} value={form.venue} onChange={(event) => setForm({ ...form, venue: event.target.value })} /></label>
            </div>
            <label>Description<textarea required minLength={10} maxLength={5000} rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            <label>Starts at<input type="datetime-local" required value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} /></label>
            <div className="form-row">
              <label>Capacity<input type="number" required min="1" max="100000" value={form.capacity} onChange={(event) => setForm({ ...form, capacity: event.target.value })} /></label>
              <label>Fee (₹)<input type="number" required min="0" step="0.01" value={form.feeRupees} onChange={(event) => setForm({ ...form, feeRupees: event.target.value })} /></label>
            </div>
            <button className="button" type="submit" disabled={busy}>{busy ? "Saving…" : editingId ? "Save changes" : "Create event"}</button>
          </form>
        </section>

        <section className="admin-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">Event list</p><h2>Current listings.</h2></div>
          </div>
          {events.length ? (
            <div className="admin-event-list">
              {events.map((event) => (
                <div className="admin-event-row" key={event.id}>
                  <button className="admin-event-select" type="button" onClick={() => setSelectedId(String(event.id))}>
                    <strong>{event.title}</strong><span>{event.seatsLeft} seats left · {event.feePaise ? currency.format(event.feeRupees) : "Free"}</span>
                  </button>
                  <button className="text-button" type="button" onClick={() => startEdit(event)}>Edit</button>
                </div>
              ))}
            </div>
          ) : <p className="muted">No events have been added.</p>}
        </section>
      </div>

      <section className="admin-panel registrations-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Attendee list</p><h2>Registrations.</h2></div>
          <div className="registration-tools">
            <label className="sr-only" htmlFor="registration-event">Choose event</label>
            <select id="registration-event" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
              <option value="">Select an event</option>
              {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
            </select>
            <button className="button button-light" type="button" disabled={!selectedId} onClick={exportCsv}>Export CSV</button>
          </div>
        </div>
        {registrations.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Ticket</th><th>Registered</th></tr></thead>
              <tbody>
                {registrations.map((registration) => (
                  <tr key={registration.id}>
                    <td>{registration.name}</td><td>{registration.email}</td>
                    <td><span className={`status status-${registration.status}`}>{registration.status}</span></td>
                    <td>{registration.ticketCode || "—"}</td><td>{formatDate(registration.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No registrations for this event yet.</p>}
      </section>
    </main>
  );
}

function NotFound() {
  return <main className="page wrap empty-state"><p className="eyebrow">404 · Wrong turn</p><h1>Nothing happening here.</h1><Link className="button" to="/">Back to Ignitia</Link></main>;
}

function Footer() {
  return (
    <footer>
      <div className="footer-inner wrap">
        <Link className="footer-mark" to="/">IGNITIA · 2026</Link>
        <p>Made with campus energy at PSIT, Kanpur.</p>
        <a className="text-link" href="#home">Back to top ↑</a>
      </div>
    </footer>
  );
}

export default App;
