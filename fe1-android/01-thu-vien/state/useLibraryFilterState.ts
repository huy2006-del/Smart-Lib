import { useState } from "react";

export type LibraryTabKey = "search" | "loans" | "reservations" | "fines";

export function useLibraryFilterState() {
  const [activeTab, setActiveTab] = useState<LibraryTabKey>("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCampusId, setSelectedCampusId] = useState("all");

  return {
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    selectedCampusId,
    setSelectedCampusId,
  };
}
