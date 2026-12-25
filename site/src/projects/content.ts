// Words for the project windows and the tags under each project. The tags on the page (index.html) are checked
// against this list by tests/projects.test.ts. Every fact comes from the project's own README or code
// (README line numbers are from the copies read on 2026-12-19).

export interface Tech { name: string; does: string }
export interface ProjectLink { label: string; href: string }
export interface Project {
  id: string
  /** The project's own link on this site: benzpham.com/#<slug>. */
  slug: string
  name: string
  /** One line of proof, shown under the name before anything is opened. */
  result: string
  what: string
  how: string[]
  built: Tech[]
  links: ProjectLink[]
}

export const PROJECTS: Project[] = [
  {
    id: 'ledger',
    slug: 'payments-ledger',
    name: 'Payments Ledger',
    // payments-ledger/README.md:3-4 (small bank backend), :13 (simulation, no real money), :6 (crash result)
    result: 'Force-quit 200 times mid-payment. $0 lost.',
    what: 'A small bank program that moves pretend money between accounts. It is built so that no cent is lost or paid twice, even if the program is killed in the middle of a payment.',
    how: [
      // README:22-23 one transaction: money, history and request ID saved together
      'A payment is saved all at once. Taking money from one account and adding it to another happen together, or not at all.',
      // README:20, :22-23, :30 unique ID per request; a retry is safe
      'Each payment request carries its own ID, like a receipt number. If a reply gets lost and the same request is sent again, the money does not move twice.',
      // README:31 row locks taken before the balance is checked
      'Accounts are locked while a payment is in progress, so two payments cannot spend the same money.',
      // README:6 and :145-146 (200 crashes, 256,959 transfers, 0 lost, 0 duplicated); :126 a script kills the system
      'To test it, a script force-quit the app, the database or both 200 times while money was moving. All 256,959 money movements were accounted for, with none lost or paid twice.',
      // portfolio/bank-web/README.md
      'The demo on this page is a browser version. It runs the same database tables and rules, but the Java payment code is rewritten in TypeScript, and its crash is simulated. The 200 crashes were on the real Java version.',
    ],
    built: [
      // src/main/java/dev/ledger/ (the code is Java)
      { name: 'Java', does: 'The language the bank is written in.' },
      // pom.xml:7-11 spring-boot-starter-parent, :55 spring-boot-starter-webmvc
      { name: 'Spring Boot', does: 'The framework that receives payment requests over the web.' },
      // README:22-34 transactions, row locks and triggers all live in Postgres; docker-compose.yml:5 image postgres:17
      { name: 'PostgreSQL', does: 'The database that stores accounts and history. It also does the locking.' },
      // README:77-83 docker compose up; Dockerfile; docker-compose.yml
      { name: 'Docker', does: 'Packages the bank and its database so they start with one command.' },
      // pom.xml:94-104 testcontainers; .github/workflows/ci.yml:9 "which Testcontainers needs"
      { name: 'Testcontainers', does: 'Starts a real database during tests, so the tests run against the real thing.' },
      // README:150-151 crash test runs on every pull request; .github/workflows/ci.yml, crash-smoke.yml
      { name: 'GitHub Actions', does: 'Runs the tests automatically, plus a short crash test before changes are merged.' },
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/jesthanpham/payments-ledger' }],
  },
  {
    id: 'qpc',
    slug: 'query-cost-predictor',
    name: 'Query Cost Predictor',
    // query-price-check/README.md:3-6 predicts cost before sending; :61-62 Shopify limits apps by points
    result: 'Exact cost on 353 of 361 requests it had never seen.',
    what: 'A tool for people who build apps on Shopify. Shopify limits how much work an app can ask for, counted in points. This tool tells you what a request will cost before you send it, and which parts cost the most.',
    how: [
      // README:94-103 reads .graphql files and queries written inside code
      'It reads a request from a file, or from inside an app’s code.',
      // README:195-208 rules from Shopify’s docs plus costs measured on a Shopify test store
      'It adds up the points using rules from Shopify’s docs, plus rules I worked out by measuring costs on a Shopify test store.',
      // README:38-47 check fails when a request is over a budget you set
      'It can fail an automatic check when a request goes over a budget you set, so an expensive request is caught before it ships.',
      // README:10-12 353 of 361 exact with the schema
      'I tested it on 361 requests it had not seen before. With Shopify’s schema file it matched the exact cost on 353 of them, and on 342 without it.',
    ],
    built: [
      // package.json (typescript), src/*.ts
      { name: 'TypeScript', does: 'The language the tool is written in.' },
      // README:3-5, :52-57 GraphQL queries in .graphql files and inline strings
      { name: 'GraphQL', does: 'The request language Shopify uses. The tool reads these requests and works out their cost.' },
      // README:16 Needs Node 24+; package.json engines
      { name: 'Node.js', does: 'Runs the tool on your own computer.' },
      // README:3, :16 "no network calls to Shopify"; :195 measuring needs a dev store; src/shopify.ts:199
      { name: 'Shopify Admin API', does: 'The Shopify service whose costs the tool predicts. I only contacted it to measure real costs while building the tool, never when you use it.' },
      // README:269-271 npm test replays 737 measured queries; package.json vitest
      { name: 'Vitest', does: 'Runs the automatic tests, which replay costs measured earlier to check that a change did not break anything.' },
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/jesthanpham/query-price-check' }],
  },
  {
    id: 'fighterprints',
    slug: 'fighterprints',
    name: 'Fighterprints',
    // ufc-fingerprints/README.md:5, :117-121 pick two fighters, see prints and a style match
    result: 'Every UFC fighter’s career, drawn as a fingerprint.',
    what: 'A website that draws each UFC fighter’s career as a fingerprint. You pick two fighters and see their prints and how alike their fighting styles are.',
    how: [
      // README:7, :30, :62 re-runs every Sunday; downloads public fight history
      'Every Sunday, a program downloads the public fight history again.',
      // README:66, :74 files name fighters but have no IDs, some names are shared
      'It cleans the messy text and works out who is who. The files give names, not IDs, and some fighters share a name.',
      // README:64-65, :70 header contract, shrink guard, checks
      'Automatic checks flag bad data. A file that comes back much smaller than last time is refused, so the good data stays.',
      // docs/pipeline.md "How a print is drawn": print drawn from stats
      'Each print is drawn from the fighter’s real fight stats.',
    ],
    built: [
      // pyproject.toml requires-python >=3.12
      { name: 'Python', does: 'The language the data pipeline is written in.' },
      // README:67-70 dbt staging and marts, tests; dbt/dbt_project.yml
      { name: 'dbt', does: 'Turns raw tables into clean, tested ones using SQL.' },
      // README:27, :30, :70 Dagster runs assets on a weekly schedule, with a freshness check
      { name: 'Dagster', does: 'Runs each step of the pipeline in the right order, and flags what failed.' },
      // README:38 Postgres is the warehouse
      { name: 'PostgreSQL', does: 'The database that holds the data at every stage.' },
      // README:57 Streamlit page; docker/start.sh:9 streamlit run app/streamlit_app.py
      { name: 'Streamlit', does: 'Makes the web page where you pick two fighters.' },
      // README:19-22 docker compose; :34 three services from one Docker image
      { name: 'Docker', does: 'Packages everything so it runs the same on my laptop and in the cloud.' },
    ],
    links: [
      { label: 'Open site', href: 'https://fighterprints.benzpham.com' },
      { label: 'GitHub', href: 'https://github.com/jesthanpham/fighterprints' },
    ],
  },
  {
    id: 'noseetranspo',
    slug: 'noseetranspo',
    name: 'NoSeeTranspo',
    // ottawa-transit-reliability/README.md:7-9 collects live feed, compares with schedule; :13 not affiliated
    result: '67% of buses on time on Dec 23. Route 7 averages 7.2 min late.',
    what: 'A website built to measure how late Ottawa’s buses run. It works out arrival times from OC Transpo’s public GPS data and compares them with the timetable. It is not connected to OC Transpo.',
    how: [
      // README:7, :34 collector every minute
      // noseetranspo.benzpham.com/data/summary.json and routes.json, read 2026-12-25 (5 full days, Dec 18 to 23)
      'On December 23, 2026 it timed 28,313 arrivals. 67% were on time, and buses ran 2.4 minutes late on average. Route 7 (Carleton to St-Laurent) averaged 7.2 minutes late. That is from only 5 full days of data so far.',
      'Every minute, a small program saves the latest vehicle positions.',
      // README:8-9, :35-36 compares with the schedule in effect that day
      'Once a day, it compares where vehicles really were with that day’s timetable.',
      // README:98 raw responses kept unchanged so past days can be rebuilt
      'The raw data is kept unchanged, so if I find a mistake I can fix it and redo past days.',
      // README:29 alarms by email; :37 dbt data-quality tests
      'Automatic tests check the data, and an alarm emails me if the collecting stops.',
    ],
    built: [
      // README:34-36 collector.py, snapshot.py, daily.py
      { name: 'Python', does: 'The language the collector and the daily comparison are written in.' },
      // README:7, :20 Lambda collector runs every minute
      { name: 'AWS Lambda', does: 'Runs the small program that saves the live data every minute, with no server for me to look after.' },
      // README:21, :98 raw responses in S3
      { name: 'S3', does: 'Amazon’s file storage. It keeps the raw location data unchanged.' },
      // README:24-26 BigQuery raw and analytics
      { name: 'BigQuery', does: 'Google’s database. It holds the data for the daily comparison.' },
      // README:25, :37 dbt models and data-quality tests
      { name: 'dbt', does: 'Turns raw vehicle positions into lateness numbers, with tests along the way.' },
      // README:39 Terraform for every cloud resource
      { name: 'Terraform', does: 'Describes the Amazon and Google cloud setup in code, so it can be rebuilt.' },
    ],
    links: [
      { label: 'Open site', href: 'https://noseetranspo.benzpham.com' },
      { label: 'GitHub', href: 'https://github.com/jesthanpham/noseetranspo' },
    ],
  },
  {
    id: 'card',
    slug: 'membership-card',
    name: 'Digital Membership Card',
    // acac/README.md:3-7 replaces plastic cards for about 150 members; built, tested, launching January 2027
    result: 'Replaces plastic cards for about 150 members. Launches January 2027.',
    what: 'A digital membership card for the Asian Canadians Association Carleton. It will replace the club’s plastic cards for about 150 members. It is built and passes its automatic tests. Next come tests on real phones, then launch in January 2027.',
    how: [
      // README:16, :19-20 sign up from a QR code in the browser, selfie
      'A student scans a QR code at the booth and signs up in the browser. Nothing to install.',
      // README:26-27 ticking clock, server time
      'The card shows a ticking clock, so a screenshot looks frozen.',
      // README:17, :29 execs mark payments and approve photos
      'Club executives mark who has paid and approve each photo.',
      // README:57-59 last verified card is saved on the phone
      'If the Wi-Fi is weak, the saved card still opens and keeps moving.',
    ],
    built: [
      // README:63 Expo Router + TypeScript
      { name: 'TypeScript', does: 'The language the app is written in.' },
      // README:19-21 Expo app exported as a website, can be built for app stores later
      { name: 'React Native (Expo)', does: 'One codebase that runs as a website and can become a phone app later.' },
      // README:64-65 Authentication, Firestore, Storage, Cloud Functions
      { name: 'Firebase', does: 'Handles sign-in, stores members and photos, and controls who can change what.' },
      // README:67-68, :79-81 Jest tests, including ones that try to break the rules
      { name: 'Jest', does: 'Runs the automatic tests, including ones that try to break the security rules.' },
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/jesthanpham/acac-membership' }],
  },
]
