package browser

import (
	"ant-chrome/backend/internal/config"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestReplaceBookmarkURLUpdatesExistingBookmark(t *testing.T) {
	userDataDir := t.TempDir()
	oldURL := "ant://fingerprint-check"
	newURL := "file:///tmp/fingerprint-check/index.html?profileId=profile-123"

	if err := EnsureDefaultBookmarks(userDataDir, []config.BrowserBookmark{{Name: "指纹检测", URL: oldURL}}); err != nil {
		t.Fatalf("EnsureDefaultBookmarks error = %v", err)
	}
	changed, err := ReplaceBookmarkURL(userDataDir, oldURL, newURL)
	if err != nil {
		t.Fatalf("ReplaceBookmarkURL error = %v", err)
	}
	if !changed {
		t.Fatalf("changed = false, want true")
	}

	data, err := os.ReadFile(filepath.Join(userDataDir, "Default", "Bookmarks"))
	if err != nil {
		t.Fatalf("read bookmarks error = %v", err)
	}
	content := string(data)
	if strings.Contains(content, oldURL) {
		t.Fatalf("bookmarks still contains old URL: %s", content)
	}
	if !strings.Contains(content, newURL) {
		t.Fatalf("bookmarks missing new URL: %s", content)
	}
}

func TestEnsureAndOverwriteDefaultBookmarksWithFolders(t *testing.T) {
	userDataDir := t.TempDir()

	// 先写入旧书签（包含后续会被覆盖清除的书签）
	err := EnsureDefaultBookmarks(userDataDir, []config.BrowserBookmark{
		{Name: "旧书签", URL: "https://old.example/"},
		{Name: "AI工具-1", URL: "https://claude.ai/", Folder: "AI 工具"},
		{Name: "AI工具-2", URL: "https://chatgpt.com/", Folder: "AI 工具"},
	})
	if err != nil {
		t.Fatalf("EnsureDefaultBookmarks error = %v", err)
	}

	data, err := os.ReadFile(filepath.Join(userDataDir, "Default", "Bookmarks"))
	if err != nil {
		t.Fatalf("read bookmarks error = %v", err)
	}
	var root map[string]interface{}
	if err := json.Unmarshal(data, &root); err != nil {
		t.Fatalf("unmarshal bookmarks error = %v", err)
	}
	bar := root["roots"].(map[string]interface{})["bookmark_bar"].(map[string]interface{})
	children := bar["children"].([]interface{})
	if len(children) != 2 {
		t.Fatalf("bookmark_bar children count = %d, want 2 (1 url + 1 folder)", len(children))
	}
	folderNode := children[1].(map[string]interface{})
	if folderNode["type"] != "folder" || folderNode["name"] != "AI 工具" {
		t.Fatalf("unexpected folder node: %#v", folderNode)
	}
	folderChildren := folderNode["children"].([]interface{})
	if len(folderChildren) != 2 {
		t.Fatalf("folder children count = %d, want 2", len(folderChildren))
	}

	// 执行覆盖同步：旧书签与旧分组应被完全替换
	err = OverwriteDefaultBookmarks(userDataDir, []config.BrowserBookmark{
		{Name: "Google", URL: "https://www.google.com/"},
		{Name: "IPPure", URL: "https://ippure.com/", Folder: "常用/检测"},
	})
	if err != nil {
		t.Fatalf("OverwriteDefaultBookmarks error = %v", err)
	}

	overwrittenData, err := os.ReadFile(filepath.Join(userDataDir, "Default", "Bookmarks"))
	if err != nil {
		t.Fatalf("read overwritten bookmarks error = %v", err)
	}
	overwrittenText := string(overwrittenData)
	if strings.Contains(overwrittenText, "https://old.example/") || strings.Contains(overwrittenText, "AI 工具") {
		t.Fatalf("overwritten bookmarks still contain old items: %s", overwrittenText)
	}
	if !strings.Contains(overwrittenText, "https://www.google.com/") || !strings.Contains(overwrittenText, "https://ippure.com/") {
		t.Fatalf("overwritten bookmarks missing new items: %s", overwrittenText)
	}
}
