// Search hits are discovery leads. Only the body returned by read can be cited.
export type SearchRequest = { kind: "web" | "podcasts"; term: string }
export type ResearchLead = {
  url: string
  title: string
  via: "web" | "podcasts" | "notes"
  episode?: { feed: string; guid: string }
}
export type ResearchPage = {
  title: string
  url: string
  body: string
  published: string | null
  format: "page" | "show"
}
export interface ResearchReader {
  search(query: SearchRequest): Promise<ResearchLead[]>
  read(lead: ResearchLead): Promise<ResearchPage>
}
