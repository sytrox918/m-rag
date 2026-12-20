"""Build a bounded, source-attributed prerequisite view from local metadata."""
from html import escape
import re

import networkx as nx
from sqlalchemy import select

from storage.postgres import SessionLocal, ContentUnitModel as Unit


def canonical(name):
    return " ".join(name.casefold().split())


class GraphService:
    def build_graph(self):
        graph = nx.DiGraph()
        fields = (Unit.id, Unit.document_id, Unit.document_name, Unit.source_type, Unit.topics,
                  Unit.prerequisites, Unit.page, Unit.slide, Unit.start_time)
        with SessionLocal() as db:
            for row in db.execute(select(*fields).execution_options(yield_per=128)):
                topics = {canonical(t) for t in row.topics or []} - {""}
                prereqs = {canonical(p) for p in row.prerequisites or []} - topics - {""}
                if not topics:
                    continue
                source = {"unit_id": row.id, "document_id": row.document_id,
                          "document_name": row.document_name, "source_type": row.source_type,
                          "page": row.page, "slide": row.slide, "start_time": row.start_time}
                for topic in sorted(topics):
                    graph.add_node(topic, type="topic")
                    sources = graph.nodes[topic].setdefault("sources", [])
                    if len(sources) < 2:
                        sources.append(source)
                    for prereq in sorted(prereqs):
                        if prereq not in graph:
                            graph.add_node(prereq, type="prerequisite", sources=[])
                        if graph.has_edge(prereq, topic):
                            graph[prereq][topic]["weight"] += 1
                        else:
                            graph.add_edge(prereq, topic, weight=1, evidence=source)
        return graph

    def _resolve(self, graph, concept):
        target = canonical(concept)
        if not target:
            return None
        if target in graph:
            return target
        return min((n for n in graph if target in n), key=lambda n: (len(n), n), default=None)

    def get_learning_path(self, target_concept, graph=None):
        graph = graph if graph is not None else self.build_graph()
        target = self._resolve(graph, target_concept)
        if target is None:
            return {"error": f"No topic matched '{target_concept}'. Try Enrich in the library."}
        curriculum = graph.subgraph(nx.ancestors(graph, target) | {target})
        try:
            order = list(nx.lexicographical_topological_sort(curriculum))
        except nx.NetworkXUnfeasible:
            return {"error": "The extracted prerequisites form a cycle. Review their sources."}
        steps = [{"concept": node, "recommended_sources": graph.nodes[node].get("sources", []),
                  "dependencies": [{"concept": p, **graph[p][node]}
                                   for p in curriculum.predecessors(node)]} for node in order]
        return {"target_concept": target, "path": steps}

    def generate_visual_graph(self, target_concept=None, graph=None):
        from pyvis.network import Network
        graph = graph if graph is not None else self.build_graph()
        if target_concept:
            target = self._resolve(graph, target_concept)
            if target is None:
                return ""
            graph = graph.subgraph(nx.ancestors(graph, target) | {target})
        if len(graph) > 150:
            return "<p>More than 150 topics. Use the reading order below or select a narrower concept.</p>"
        net = Network(height="500px", width="100%", bgcolor="#FBFAF6", font_color="#192E2B",
                      directed=True, cdn_resources="in_line")
        identifiers = {name: i for i, name in enumerate(graph)}
        for node, data in graph.nodes(data=True):
            color = "#5CA08A" if data["type"] == "topic" else "#E7A552"
            net.add_node(identifiers[node], label=escape(node.title()), color=color, shape="dot", size=20)
        for source, target in graph.edges():
            net.add_edge(identifiers[source], identifiers[target], color="#666666")
        net.repulsion(node_distance=150, spring_length=100)
        # PyVis includes two optional external Bootstrap imports even in inline mode.
        return re.sub(r'<link\s+href="https://cdn\.jsdelivr\.net/npm/bootstrap[^>]+>|'
                      r'<script\s+src="https://cdn\.jsdelivr\.net/npm/bootstrap[^>]+></script>',
                      "", net.generate_html())


graph_service = GraphService()
