// ##### ==============================================================================
// ##### Notes: Log files are written with Deno's own file APIs (issue #87).
// ##### Writes are synchronous so that lines appended one after another keep their order,
// ##### and callers (which never awaited these functions) see the file updated on return.
// ##### A failed write is reported on the console and never stops the run.
// ##### ==============================================================================

// #######################################
// ##### Function to log_new (START) #####
// #######################################
// ##### Note: To write logs which are new (replaces any earlier content)
export function function_log_new(dir, filename, c) {
  const filename_path = `${dir}${filename}`;

  try {
    Deno.writeTextFileSync(filename_path, String(c));
  } catch (err) {
    console.log(`Log(function_log_new): could not write ${filename_path}: ${err}`);
  }

  return 0;
}
// #####################################
// ##### Function to log_new (END) #####
// #####################################

// ##########################################
// ##### Function to log_append (START) #####
// ##########################################
// ##### Note: To append a line to a log file, creating the file if needed.
// ##### Each entry starts with "\r\n", as before the switch to Deno APIs, so readers of these
// ##### logs (e.g. writeReport() in process.js) see the same layout.
export function function_log_append(dir, filename, c) {
  const filename_path = `${dir}${filename}`;

  try {
    Deno.writeTextFileSync(filename_path, "\r\n" + c, { append: true });
  } catch (err) {
    console.log(`Log(function_log_append): could not append to ${filename_path}: ${err}`);
  }

  return 0;
}
// ########################################
// ##### Function to log_append (END) #####
// ########################################
