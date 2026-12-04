import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApi, useApiList } from "../api";
import "./Manager.css";

const modules = [
    { id: "home", label: "Overview" },
    { id: "customer", label: "Customers" },
    { id: "vendor", label: "Vendors" },
    { id: "sales", label: "Sales" },
    { id: "finance", label: "Finance" },
    { id: "collection", label: "Collection" },
    { id: "inventory", label: "Inventory" },
];

const taskStatuses = ["Not started", "In progress", "Needs review", "Complete"];
const roles = ["Operations lead", "Accounts", "Dairy supervisor", "Delivery coordinator", "Custom"];

function initials(name) {
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("");
}

function getModuleLabel(moduleId) {
    return modules.find((module) => module.id === moduleId)?.label ?? moduleId;
}

export default function Manager() {
    const navigate = useNavigate();
    const { request } = useApi();
    const { data: apiTeam, reload: reloadTeam, error: teamError } = useApiList("team-members");
    const { data: apiTasks, reload: reloadTasks, error: tasksError } = useApiList("tasks");
    const team = useMemo(() => apiTeam.map((member) => ({
        ...member,
        id: String(member.id),
        status: member.is_active ? "Active" : "Paused",
    })), [apiTeam]);
    const tasks = useMemo(() => apiTasks.map((task) => ({
        ...task,
        id: String(task.id),
        assigneeId: task.assignee ? String(task.assignee) : "",
    })), [apiTasks]);
    const [activeMember, setActiveMember] = useState(null);
    const [permissionDraft, setPermissionDraft] = useState([]);
    const [memberFormOpen, setMemberFormOpen] = useState(false);
    const [taskFormOpen, setTaskFormOpen] = useState(false);
    const [notice, setNotice] = useState("");
    const [memberForm, setMemberForm] = useState({ name: "", role: roles[0], permissions: ["home"] });
    const [taskForm, setTaskForm] = useState({
        title: "",
        module: modules[0].id,
        assigneeId: "",
        due: "",
    });

    const availableTaskAssignees = useMemo(
        () => team.filter((member) => member.status === "Active" && member.permissions.includes(taskForm.module)),
        [team, taskForm.module],
    );
    const activeCount = team.filter((member) => member.status === "Active").length;
    const openTaskCount = tasks.filter((task) => task.status !== "Complete").length;
    const reviewTaskCount = tasks.filter((task) => task.status === "Needs review").length;
    const assignedModuleCount = new Set(team.flatMap((member) => member.permissions)).size;

    function openPermissions(member) {
        setActiveMember(member);
        setPermissionDraft([...member.permissions]);
        setNotice("");
    }

    function togglePermission(moduleId, setter, current) {
        setter(current.includes(moduleId)
            ? current.filter((permission) => permission !== moduleId)
            : [...current, moduleId]);
    }

    async function savePermissions(event) {
        event.preventDefault();
        if (!activeMember || permissionDraft.length === 0) {
            setNotice("Assign at least one workspace area before saving.");
            return;
        }

        try {
            await request(`team-members/${activeMember.id}`, {
                method: "PATCH",
                body: JSON.stringify({ permissions: permissionDraft }),
            });
            const tasksToUnassign = tasks.filter((task) => (
                task.assigneeId === activeMember.id && !permissionDraft.includes(task.module)
            ));
            await Promise.all(tasksToUnassign.map((task) => request(`tasks/${task.id}`, {
                method: "PATCH",
                body: JSON.stringify({ assignee: null }),
            })));
            await Promise.all([reloadTeam(), reloadTasks()]);
            setActiveMember(null);
            setNotice(`Workspace access updated for ${activeMember.name}.`);
        } catch (error) {
            setNotice(error.message);
        }
    }

    async function addMember(event) {
        event.preventDefault();
        const name = memberForm.name.trim();
        if (!name || memberForm.permissions.length === 0) {
            setNotice("Enter a name and assign at least one workspace area.");
            return;
        }

        try {
            await request("team-members", {
                method: "POST",
                body: JSON.stringify({
                    name,
                    role: memberForm.role,
                    is_active: true,
                    permissions: memberForm.permissions,
                }),
            });
            await reloadTeam();
            setMemberForm({ name: "", role: roles[0], permissions: ["home"] });
            setMemberFormOpen(false);
            setNotice(`${name} added to the team.`);
        } catch (error) {
            setNotice(error.message);
        }
    }

    async function addTask(event) {
        event.preventDefault();
        const title = taskForm.title.trim();
        const assignee = team.find((member) => member.id === taskForm.assigneeId);
        if (!title || !assignee || assignee.status !== "Active" || !assignee.permissions.includes(taskForm.module)) {
            setNotice("Choose an active team member with access to the selected workspace area.");
            return;
        }

        try {
            await request("tasks", {
                method: "POST",
                body: JSON.stringify({
                    title,
                    module: taskForm.module,
                    assignee: Number(assignee.id),
                    due: taskForm.due || "No due time",
                    status: "Not started",
                }),
            });
            await reloadTasks();
            setTaskForm({ title: "", module: modules[0].id, assigneeId: "", due: "" });
            setTaskFormOpen(false);
            setNotice(`Task assigned to ${assignee.name}.`);
        } catch (error) {
            setNotice(error.message);
        }
    }

    async function toggleMemberStatus(member) {
        const nextStatus = member.status === "Active" ? "Paused" : "Active";
        try {
            await request(`team-members/${member.id}`, {
                method: "PATCH",
                body: JSON.stringify({ is_active: nextStatus === "Active" }),
            });
            if (nextStatus === "Paused") {
                const assignedTasks = tasks.filter((task) => task.assigneeId === member.id);
                await Promise.all(assignedTasks.map((task) => request(`tasks/${task.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ assignee: null }),
                })));
            }
            await Promise.all([reloadTeam(), reloadTasks()]);
            setNotice(`${member.name} is now ${nextStatus.toLowerCase()}.`);
        } catch (error) {
            setNotice(error.message);
        }
    }

    async function updateTaskStatus(taskId, taskStatus) {
        try {
            await request(`tasks/${taskId}`, {
                method: "PATCH",
                body: JSON.stringify({ status: taskStatus }),
            });
            await reloadTasks();
        } catch (error) {
            setNotice(error.message);
        }
    }

    async function updateTaskAssignee(task, assigneeId) {
        const assignee = team.find((member) => member.id === assigneeId);
        if (assignee && (assignee.status !== "Active" || !assignee.permissions.includes(task.module))) {
            setNotice("That team member does not have access to this workspace area.");
            return;
        }

        try {
            await request(`tasks/${task.id}`, {
                method: "PATCH",
                body: JSON.stringify({ assignee: assigneeId ? Number(assigneeId) : null }),
            });
            await reloadTasks();
            setNotice(assignee ? `Task reassigned to ${assignee.name}.` : "Task marked as unassigned.");
        } catch (error) {
            setNotice(error.message);
        }
    }

    function updateTaskModule(moduleId) {
        const available = team.find((member) => (
            member.status === "Active" && member.permissions.includes(moduleId)
        ));
        setTaskForm((current) => ({ ...current, module: moduleId, assigneeId: available?.id ?? "" }));
    }

    return (
        <main className="manager-page">
            <header className="manager-header">
                <div>
                    <button className="manager-back" type="button" onClick={() => navigate("/home")}>← Dashboard</button>
                    <p className="manager-eyebrow">SHUDDH DAIRY FARM · WORKSPACE CONTROL</p>
                    <h1>Manager</h1>
                    <p className="manager-subtitle">Coordinate daily operations and control each team member's workspace access.</p>
                </div>
                <div className="manager-header-actions">
                    <button className="manager-secondary-button" type="button" onClick={() => { setNotice(""); setMemberFormOpen(true); }}>+ Add team member</button>
                    <button className="manager-primary-button" type="button" onClick={() => { setNotice(""); setTaskFormOpen(true); }}>+ Assign task</button>
                </div>
            </header>

            <section className="manager-summary" aria-label="Team overview">
                <article className="manager-summary-card">
                    <span className="manager-summary-icon green">♙</span>
                    <span className="manager-summary-label">Active team</span>
                    <strong>{activeCount}<small> / {team.length}</small></strong>
                    <span className="manager-summary-note">Team members available</span>
                </article>
                <article className="manager-summary-card">
                    <span className="manager-summary-icon blue">▣</span>
                    <span className="manager-summary-label">Open tasks</span>
                    <strong>{openTaskCount}</strong>
                    <span className="manager-summary-note">Across all operational areas</span>
                </article>
                <article className="manager-summary-card">
                    <span className="manager-summary-icon amber">◷</span>
                    <span className="manager-summary-label">Needs review</span>
                    <strong>{reviewTaskCount}</strong>
                    <span className="manager-summary-note">Tasks awaiting follow-up</span>
                </article>
                <article className="manager-summary-card">
                    <span className="manager-summary-icon violet">⌘</span>
                    <span className="manager-summary-label">Areas assigned</span>
                    <strong>{assignedModuleCount}<small> / {modules.length}</small></strong>
                    <span className="manager-summary-note">Workspace areas in use</span>
                </article>
            </section>

            {(teamError || tasksError) && <p role="alert">{teamError || tasksError}</p>}
            {notice && <div className="manager-notice" role="status">{notice}</div>}

            <section className="manager-panel" aria-labelledby="team-access-title">
                <div className="manager-section-heading">
                    <div>
                        <span className="manager-eyebrow">PEOPLE & ACCESS</span>
                        <h2 id="team-access-title">Team permissions</h2>
                    </div>
                    <span className="manager-count">{team.length} members</span>
                </div>
                <div className="manager-table-wrap">
                    <table className="manager-table">
                        <thead>
                            <tr><th>Team member</th><th>Role</th><th>Workspace access</th><th>Status</th><th>Manage</th></tr>
                        </thead>
                        <tbody>
                            {team.length ? team.map((member) => (
                                    <tr key={member.id}>
                                        <td>
                                            <div className="manager-person">
                                                <span className="manager-avatar">{initials(member.name)}</span>
                                                <strong>{member.name}</strong>
                                            </div>
                                        </td>
                                        <td>{member.role}</td>
                                        <td>
                                            <div className="manager-permission-list">
                                                {member.permissions.length
                                                    ? member.permissions.map((permission) => (
                                                        <span className="manager-permission-chip" key={permission}>{getModuleLabel(permission)}</span>
                                                    ))
                                                    : <span className="manager-muted">No areas assigned</span>}
                                            </div>
                                        </td>
                                        <td><span className={`manager-status ${member.status.toLowerCase()}`}>{member.status}</span></td>
                                        <td>
                                            <div className="manager-row-actions">
                                                <button className="manager-text-button" type="button" onClick={() => openPermissions(member)}>Edit access</button>
                                                <button className="manager-text-button quiet" type="button" onClick={() => toggleMemberStatus(member)}>
                                                    {member.status === "Active" ? "Pause" : "Activate"}
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                )) : <tr><td className="manager-empty" colSpan="5">No team members yet. Add a member to assign workspace access.</td></tr>}
                        </tbody>
                    </table>
                </div>
            </section>

            <section className="manager-panel manager-tasks-panel" aria-labelledby="tasks-title">
                <div className="manager-section-heading">
                    <div>
                        <span className="manager-eyebrow">DAILY OPERATIONS</span>
                        <h2 id="tasks-title">Assigned work</h2>
                    </div>
                    <span className="manager-count">{tasks.length} tasks</span>
                </div>
                <div className="manager-table-wrap">
                    <table className="manager-table task-table">
                        <thead>
                            <tr><th>Task</th><th>Workspace area</th><th>Assigned to</th><th>Due</th><th>Status</th></tr>
                        </thead>
                        <tbody>
                            {tasks.length ? tasks.map((task) => {
                                    const assignee = team.find((member) => member.id === task.assigneeId);
                                    return (
                                        <tr key={task.id}>
                                            <td><strong>{task.title}</strong></td>
                                            <td><span className="manager-module-label">{getModuleLabel(task.module)}</span></td>
                                            <td>
                                                <select
                                                    className="manager-assignee-select"
                                                    value={task.assigneeId}
                                                    aria-label={`Assignee for ${task.title}`}
                                                    onChange={(event) => updateTaskAssignee(task, event.target.value)}
                                                >
                                                    <option value="">Unassigned</option>
                                                    {team.filter((member) => member.status === "Active" && member.permissions.includes(task.module))
                                                        .map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                                                </select>
                                                {!assignee && <span className="manager-unassigned">Needs assignment</span>}
                                            </td>
                                            <td>{task.due}</td>
                                            <td>
                                                <select
                                                    className={`manager-task-status ${task.status.toLowerCase().replaceAll(" ", "-")}`}
                                                    value={task.status}
                                                    aria-label={`Status for ${task.title}`}
                                                    onChange={(event) => updateTaskStatus(task.id, event.target.value)}
                                                >
                                                    {taskStatuses.map((status) => <option key={status}>{status}</option>)}
                                                </select>
                                            </td>
                                        </tr>
                                    );
                                }) : <tr><td className="manager-empty" colSpan="5">No tasks assigned yet. Add a task to get operations moving.</td></tr>}
                        </tbody>
                    </table>
                </div>
            </section>

            <p className="manager-disclaimer">
                Permission assignments are a frontend workspace preview. Enforce access on the server before using them to protect business data.
            </p>

            {activeMember && (
                <div className="manager-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveMember(null); }}>
                    <section className="manager-modal" role="dialog" aria-modal="true" aria-labelledby="permission-modal-title">
                        <div className="manager-modal-heading">
                            <div><span className="manager-eyebrow">ACCESS CONTROL</span><h2 id="permission-modal-title">Edit {activeMember.name}</h2></div>
                            <button className="manager-modal-close" type="button" aria-label="Close dialog" onClick={() => setActiveMember(null)}>×</button>
                        </div>
                        <form onSubmit={savePermissions}>
                            <p className="manager-modal-description">Choose the workspace areas this team member can use.</p>
                            <div className="manager-checkbox-grid">
                                {modules.map((module) => (
                                    <label className="manager-checkbox-option" key={module.id}>
                                        <input
                                            type="checkbox"
                                            checked={permissionDraft.includes(module.id)}
                                            onChange={() => togglePermission(module.id, setPermissionDraft, permissionDraft)}
                                        />
                                        <span>{module.label}</span>
                                    </label>
                                ))}
                            </div>
                            <div className="manager-modal-actions">
                                <button className="manager-secondary-button" type="button" onClick={() => setActiveMember(null)}>Cancel</button>
                                <button className="manager-primary-button" type="submit">Save access</button>
                            </div>
                        </form>
                    </section>
                </div>
            )}

            {memberFormOpen && (
                <div className="manager-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setMemberFormOpen(false); }}>
                    <section className="manager-modal" role="dialog" aria-modal="true" aria-labelledby="add-member-title">
                        <div className="manager-modal-heading">
                            <div><span className="manager-eyebrow">TEAM SETUP</span><h2 id="add-member-title">Add team member</h2></div>
                            <button className="manager-modal-close" type="button" aria-label="Close dialog" onClick={() => setMemberFormOpen(false)}>×</button>
                        </div>
                        <form onSubmit={addMember}>
                            <label className="manager-field">Full name
                                <input value={memberForm.name} onChange={(event) => setMemberForm({ ...memberForm, name: event.target.value })} maxLength={70} required />
                            </label>
                            <label className="manager-field">Role
                                <select value={memberForm.role} onChange={(event) => setMemberForm({ ...memberForm, role: event.target.value })}>
                                    {roles.map((role) => <option key={role}>{role}</option>)}
                                </select>
                            </label>
                            <fieldset className="manager-fieldset">
                                <legend>Workspace access</legend>
                                <div className="manager-checkbox-grid">
                                    {modules.map((module) => (
                                        <label className="manager-checkbox-option" key={module.id}>
                                            <input
                                                type="checkbox"
                                                checked={memberForm.permissions.includes(module.id)}
                                                onChange={() => togglePermission(module.id, (permissions) => setMemberForm((current) => ({ ...current, permissions })), memberForm.permissions)}
                                            />
                                            <span>{module.label}</span>
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                            <div className="manager-modal-actions">
                                <button className="manager-secondary-button" type="button" onClick={() => setMemberFormOpen(false)}>Cancel</button>
                                <button className="manager-primary-button" type="submit">Add member</button>
                            </div>
                        </form>
                    </section>
                </div>
            )}

            {taskFormOpen && (
                <div className="manager-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setTaskFormOpen(false); }}>
                    <section className="manager-modal" role="dialog" aria-modal="true" aria-labelledby="add-task-title">
                        <div className="manager-modal-heading">
                            <div><span className="manager-eyebrow">DAILY OPERATIONS</span><h2 id="add-task-title">Assign a task</h2></div>
                            <button className="manager-modal-close" type="button" aria-label="Close dialog" onClick={() => setTaskFormOpen(false)}>×</button>
                        </div>
                        <form onSubmit={addTask}>
                            <label className="manager-field">Task
                                <input value={taskForm.title} onChange={(event) => setTaskForm({ ...taskForm, title: event.target.value })} placeholder="What needs to be done?" maxLength={100} required />
                            </label>
                            <label className="manager-field">Workspace area
                                <select value={taskForm.module} onChange={(event) => updateTaskModule(event.target.value)}>
                                    {modules.map((module) => <option key={module.id} value={module.id}>{module.label}</option>)}
                                </select>
                            </label>
                            <label className="manager-field">Assign to
                                <select
                                    value={taskForm.assigneeId}
                                    onChange={(event) => setTaskForm({ ...taskForm, assigneeId: event.target.value })}
                                    required
                                    disabled={!availableTaskAssignees.length}
                                >
                                    <option value="">{availableTaskAssignees.length ? "Select a team member" : "No active member has access"}</option>
                                    {availableTaskAssignees.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                                </select>
                            </label>
                            <label className="manager-field">Due
                                <input value={taskForm.due} onChange={(event) => setTaskForm({ ...taskForm, due: event.target.value })} placeholder="e.g. Today · 4:00 PM" maxLength={40} />
                            </label>
                            {!availableTaskAssignees.length && <p className="manager-form-help">No active team member currently has access to this area. Update team permissions first.</p>}
                            <div className="manager-modal-actions">
                                <button className="manager-secondary-button" type="button" onClick={() => setTaskFormOpen(false)}>Cancel</button>
                                <button className="manager-primary-button" type="submit" disabled={!availableTaskAssignees.length}>Assign task</button>
                            </div>
                        </form>
                    </section>
                </div>
            )}
        </main>
    );
}
