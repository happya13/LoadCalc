"""Use the same project file menu as a keyboard or pointer user."""
def click_action(page, action, suffix=""):
    target = page.locator(f'[data-action="{action}"]{suffix}').first
    if action in {"import", "new", "export", "backup"} and page.locator(
        f'.project-files:not([open]) [data-action="{action}"]'
    ).count():
        page.locator(".project-files > summary").click()
    target.click()
