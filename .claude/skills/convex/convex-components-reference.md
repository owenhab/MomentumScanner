# Convex Components Reference

Convex components are independent, modular TypeScript building blocks for backend development. They are installed via npm (`npm i @convex-dev/[component-name]`) and provide sandboxed data and code with explicit API interactions.

## Key Features
- Extend native features without third-party services
- Clean npm package installation with documented APIs
- Backend and database best practices baked in
- Automatic data encapsulation in sandboxes (component tables are isolated from app tables)

## Available Components

### AI
| Component | Package | Description |
|-----------|---------|-------------|
| AI Agent | `@convex-dev/agent` | Organizes workflows with message history and vector search |
| RAG | `@convex-dev/rag` | Retrieval-Augmented Generation for AI products |
| Persistent Text Streaming | `@convex-dev/persistent-text-streaming` | Real-time text streaming with database storage |
| Durable Agents | `@convex-dev/durable-agents` | Long-running AI agents that survive failures |
| DatabaseChat | `@convex-dev/database-chat` | Plain English data queries |
| Firecrawl Scrape | `@convex-dev/firecrawl-scrape` | URL scraping with markdown/JSON output |
| Neutral Cost | `@convex-dev/neutral-cost` | Tracks AI and tool usage costs |

### Authentication
| Component | Package | Description |
|-----------|---------|-------------|
| Better Auth | `@convex-dev/better-auth` | Integration layer for authentication |
| WorkOS AuthKit | `@convex-dev/workos-authkit` | Event-driven auth with database sync |

### Backend Capabilities
| Component | Package | Description |
|-----------|---------|-------------|
| Rate Limiter | `@convex-dev/rate-limiter` | Application-layer rate limiting |
| Action Cache | `@convex-dev/action-cache` | Caches expensive operations with expiration |
| Presence | `@convex-dev/presence` | Real-time user presence tracking |
| Files Control | `@convex-dev/files-control` | Secure uploads with access control |
| Timeline | `@convex-dev/timeline` | Undo/redo state management |
| ConvexFS | `@convex-dev/convexfs` | Globally distributed file storage |
| Nano Banana | `@convex-dev/nano-banana` | AI image generation with persistence |
| Debouncer | `@convex-dev/debouncer` | Debounces expensive operations |

### Database Management
| Component | Package | Description |
|-----------|---------|-------------|
| Migrations | `@convex-dev/migrations` | Long-running data migrations framework |
| Aggregate | `@convex-dev/aggregate` | Denormalized sum/count tracking |
| Sharded Counter | `@convex-dev/sharded-counter` | High-throughput scalable counters |
| Geospatial | `@convex-dev/geospatial` | Map point queries within regions |

### Durable Functions
| Component | Package | Description |
|-----------|---------|-------------|
| Workpool | `@convex-dev/workpool` | Priority-based async operation queues |
| Workflow | `@convex-dev/workflow` | Long-running code flows with retries |
| Action Retrier | `@convex-dev/action-retrier` | Reliability for external services |
| Crons | `@convex-dev/crons` | Scheduled function execution |

### Integrations
| Component | Package | Description |
|-----------|---------|-------------|
| Resend | `@convex-dev/resend` | Transactional email service |
| Cloudflare R2 | `@convex-dev/cloudflare-r2` | File storage and serving |
| Expo Push Notifications | `@convex-dev/expo-push-notifications` | Push notification management |
| Collaborative Text Editor Sync | `@convex-dev/collaborative-text-editor-sync` | ProseMirror/Tiptap integration |
| Twilio SMS | `@convex-dev/twilio-sms` | SMS sending and receiving |
| LaunchDarkly | `@convex-dev/launchdarkly` | Feature flag synchronization |
| Loops | `@convex-dev/loops` | Email marketing platform integration |
| OSS Stats | `@convex-dev/oss-stats` | GitHub/npm data sync |
| Cloudinary | `@convex-dev/cloudinary` | Image upload and transformation |
| Transloadit | `@convex-dev/transloadit` | Assembly creation and Uppy signing |

### Payments & Billing
| Component | Package | Description |
|-----------|---------|-------------|
| Stripe | `@convex-dev/stripe` | Payment, subscription, and billing integration |
| Autumn | `@convex-dev/autumn` | Pricing and billing database |
| Polar | `@convex-dev/polar` | Subscription and billing integration |
| Dodo Payments | `@convex-dev/dodo-payments` | SaaS/AI billing solution |

## Important Notes
- Component tables are sandboxed and isolated from app tables
- Access requires explicit API calls
- Components are open source; usage charges apply based on implementation
- Custom components can be built following the component authoring documentation
- Full docs: https://docs.convex.dev/components
